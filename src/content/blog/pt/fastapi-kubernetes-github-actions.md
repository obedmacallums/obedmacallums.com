---
author: Obed Macallums
pubDatetime: 2026-11-19T12:35:30Z
title: "Implantando uma aplicação FastAPI no Kubernetes com GitHub Actions"
featured: false
draft: false
tags:
  - fastapi
  - kubernetes
  - docker
  - cicd
  - devops
  - github
description: "Construa um pipeline de implantação de ponta a ponta para um serviço FastAPI. Containerize a aplicação com um Dockerfile enxuto, escreva manifestos do Kubernetes prontos para produção com health probes, limites de recursos e ConfigMaps, e automatize os testes, a publicação de imagens no GitHub Container Registry e os rolling updates com GitHub Actions."
translationOf: "fastapi-kubernetes-github-actions"
sourceHash: "2b0214a60cf71e254487c2ff8530404af12fc86260eb81bc5ed0cc6986ba8d58"
translatedAt: "2026-12-14T18:34:10.316Z"
---

Escrever um serviço FastAPI é a parte fácil. Fazer com que cada commit na `main` seja testado, empacotado em uma imagem imutável e implantado em um cluster Kubernetes sem tempo de inatividade é onde a maioria dos projetos começa a acumular scripts de shell e conhecimento que só existe na cabeça de algumas pessoas. Neste artigo, construímos esse caminho de ponta a ponta: uma pequena aplicação **FastAPI**, uma imagem **Docker**, um conjunto de manifestos do **Kubernetes** com health probes e limites de recursos, e um pipeline do **GitHub Actions** que testa, constrói, publica e implanta cada mudança automaticamente.

## Índice

## O que vamos construir

Os artigos anteriores deste blog abordaram cada peça separadamente: [os fundamentos do FastAPI](/pt/posts/introduction-to-fastapi/), [os conceitos básicos do Kubernetes](/pt/posts/introduction-to-kubernetes/), [os workflows do GitHub Actions](/pt/posts/github-actions-cicd/) e [a orquestração local com Docker Compose](/pt/posts/docker-compose-guide/). Aqui, nós as conectamos em um único pipeline de entrega:

1. Uma pessoa desenvolvedora faz push na `main` (ou abre um pull request).
2. O GitHub Actions executa a suíte de testes com `pytest`.
3. Se os testes passarem na `main`, o workflow constrói uma imagem Docker e a publica no **GitHub Container Registry (GHCR)**, com a tag do SHA do commit.
4. O workflow atualiza o Deployment do Kubernetes para essa imagem exata e espera o rollout terminar.
5. O Kubernetes faz um rolling update e só envia tráfego para os novos Pods quando a readiness probe deles passa.

A estrutura final do repositório fica assim:

```bash
fastapi-k8s-demo/
├── app/
│   ├── __init__.py
│   └── main.py
├── tests/
│   └── test_main.py
├── k8s/
│   ├── namespace.yaml
│   ├── configmap.yaml
│   ├── deployment.yaml
│   └── service.yaml
├── .github/
│   └── workflows/
│       └── deploy.yaml
├── .dockerignore
├── Dockerfile
├── requirements.txt
└── requirements-dev.txt
```

## A aplicação FastAPI

A aplicação é pequena de propósito, mas inclui as duas coisas de que o Kubernetes precisa em qualquer serviço: um endpoint de **liveness** ("o processo está vivo?") e um de **readiness** ("ele pode receber tráfego agora?"). Ela também lê sua configuração de variáveis de ambiente, para que a mesma imagem possa rodar em qualquer ambiente.

```python
# app/main.py
import os

from fastapi import FastAPI
from pydantic import BaseModel

APP_VERSION = os.getenv("APP_VERSION", "dev")
GREETING = os.getenv("GREETING", "Hello")

app = FastAPI(title="fastapi-k8s-demo", version=APP_VERSION)


class Item(BaseModel):
    name: str
    price: float


@app.get("/")
def root():
    return {"message": f"{GREETING} from Kubernetes!", "version": APP_VERSION}


@app.get("/healthz")
def healthz():
    """Liveness probe: o processo está ativo e o event loop responde."""
    return {"status": "ok"}


@app.get("/readyz")
def readyz():
    """Readiness probe: as dependências (banco, cache, modelos) estão prontas.

    Em um serviço real, verifique suas conexões aqui e retorne um 503
    quando a aplicação ainda não puder atender requisições.
    """
    return {"status": "ready"}


@app.post("/items")
def create_item(item: Item):
    return {"name": item.name, "price_with_tax": round(item.price * 1.19, 2)}
```

Manter liveness e readiness separados faz diferença. Se o banco de dados cair, você quer que a readiness probe falhe para que o Kubernetes pare de enviar tráfego ao Pod, mas **não** quer que a liveness probe falhe, porque reiniciar o container não consertaria o banco de dados.

### Dependências

Separe as dependências de execução das de desenvolvimento para que a imagem de produção continue pequena:

```bash
# requirements.txt
fastapi>=0.110,<1.0
uvicorn[standard]>=0.29,<1.0
```

```bash
# requirements-dev.txt
-r requirements.txt
pytest>=8.0
httpx>=0.27
```

O `httpx` é exigido pelo `TestClient` do FastAPI.

### Testes

O pipeline vai se recusar a implantar qualquer coisa que não passe nestes testes:

```python
# tests/test_main.py
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root():
    response = client.get("/")
    assert response.status_code == 200
    assert "message" in response.json()


def test_health_endpoints():
    assert client.get("/healthz").status_code == 200
    assert client.get("/readyz").status_code == 200


def test_create_item():
    response = client.post("/items", json={"name": "sensor", "price": 100})
    assert response.status_code == 200
    assert response.json() == {"name": "sensor", "price_with_tax": 119.0}
```

Execute-os localmente antes de continuar:

```bash
pip install -r requirements-dev.txt
pytest -q
uvicorn app.main:app --reload
```

## Containerizando o serviço

Um bom Dockerfile para Kubernetes tem três propriedades: é pequeno, roda com um usuário sem privilégios de root e inicia o servidor diretamente (para que sinais como `SIGTERM` cheguem ao Uvicorn e ele possa encerrar de forma graciosa durante os rolling updates).

```dockerfile
# Dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Instalar primeiro as dependências para aproveitar o cache de camadas
COPY requirements.txt .
RUN pip install -r requirements.txt

# Copiar o código da aplicação
COPY app ./app

# Criar um usuário sem privilégios e trocar para ele
RUN useradd --create-home --uid 10001 appuser
USER 10001

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

Algumas escolhas deliberadas:

- **Um processo Uvicorn por container.** No Kubernetes, o escalonamento horizontal é feito adicionando Pods, não adicionando workers dentro de um container. Isso mantém o uso de memória previsível e dá sentido aos limites de recursos.
- **`CMD` na forma exec.** Usar a forma de array JSON faz o Uvicorn rodar como PID 1 e receber os sinais de término diretamente.
- **`USER` numérico.** Usar um UID permite que o Kubernetes verifique a configuração de segurança `runAsNonRoot` que vamos adicionar mais adiante.

Adicione um `.dockerignore` para que testes, histórico do Git e ambientes virtuais locais nunca acabem dentro da imagem:

```bash
# .dockerignore
.git
.github
.venv
__pycache__
*.pyc
tests
k8s
```

Construa e execute localmente para garantir que funciona:

```bash
docker build -t fastapi-k8s-demo:local .
docker run --rm -p 8000:8000 -e GREETING=Hola fastapi-k8s-demo:local
curl http://localhost:8000/
```

## Escrevendo os manifestos do Kubernetes

Vamos manter os manifestos como YAML puro no diretório `k8s/`. Ferramentas como Helm ou Kustomize valem a pena mais adiante, mas manifestos puros deixam cada peça visível.

### Namespace

Isolar a aplicação em seu próprio namespace simplifica as permissões e a limpeza:

```yaml
# k8s/namespace.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: fastapi-demo
```

### ConfigMap

A configuração que não é secreta fica em um ConfigMap e é injetada como variáveis de ambiente:

```yaml
# k8s/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: fastapi-demo-config
  namespace: fastapi-demo
data:
  GREETING: "Hello"
```

Para valores sensíveis (senhas de banco de dados, API keys), use um `Secret` e referencie-o da mesma forma com `secretRef`.

### Deployment

É no Deployment que está a maior parte do que deixa o serviço pronto para produção:

```yaml
# k8s/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: fastapi-demo
  namespace: fastapi-demo
  labels:
    app: fastapi-demo
spec:
  replicas: 3
  revisionHistoryLimit: 5
  selector:
    matchLabels:
      app: fastapi-demo
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  template:
    metadata:
      labels:
        app: fastapi-demo
    spec:
      securityContext:
        runAsNonRoot: true
      containers:
        - name: api
          image: ghcr.io/your-user/fastapi-k8s-demo:latest
          imagePullPolicy: IfNotPresent
          ports:
            - name: http
              containerPort: 8000
          envFrom:
            - configMapRef:
                name: fastapi-demo-config
          env:
            - name: APP_VERSION
              value: "manual"
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              memory: 256Mi
          readinessProbe:
            httpGet:
              path: /readyz
              port: http
            initialDelaySeconds: 3
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 10
            periodSeconds: 10
            failureThreshold: 3
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
```

O que cada bloco faz:

- **`strategy.rollingUpdate`**: com `maxUnavailable: 0` e `maxSurge: 1`, o Kubernetes cria um Pod novo, espera que ele fique pronto e só então encerra um antigo. A capacidade nunca cai abaixo de três réplicas durante uma implantação.
- **`readinessProbe`**: um Pod só é adicionado aos endpoints do Service depois que `/readyz` retorna um status de sucesso. É isso que torna o rolling update livre de tempo de inatividade.
- **`livenessProbe`**: se `/healthz` falhar três vezes seguidas, o kubelet reinicia o container.
- **`resources`**: os requests dizem ao scheduler quanta capacidade reservar; o limite de memória protege o nó de um processo descontrolado. Não definir limite de CPU evita o throttling de CPU, uma escolha comum e razoável para APIs sensíveis à latência.
- **`securityContext`**: o container roda com um usuário sem privilégios de root e um sistema de arquivos somente leitura. Como nossa aplicação não grava nada em disco (`PYTHONDONTWRITEBYTECODE=1`), isso funciona sem ajustes.
- **`image`**: a tag `latest` aqui é apenas um marcador para o primeiro apply. O pipeline sempre a substituirá por uma imagem imutável com a tag do SHA.

### Service

O Service dá aos Pods um nome DNS estável e balanceia a carga entre as réplicas prontas:

```yaml
# k8s/service.yaml
apiVersion: v1
kind: Service
metadata:
  name: fastapi-demo
  namespace: fastapi-demo
spec:
  type: ClusterIP
  selector:
    app: fastapi-demo
  ports:
    - name: http
      port: 80
      targetPort: http
```

O `ClusterIP` mantém o serviço interno. Para expô-lo publicamente, mude o tipo para `LoadBalancer` em um provedor de nuvem ou coloque um Ingress na frente dele.

## Testando os manifestos localmente com kind

Antes de configurar a CI, valide os manifestos em um cluster real. O [kind](https://kind.sigs.k8s.io/) executa o Kubernetes dentro de containers Docker e é ideal para isso:

```bash
# Criar um cluster local
kind create cluster --name fastapi-demo

# Carregar a imagem construída localmente nos nós do cluster
docker build -t fastapi-k8s-demo:local .
kind load docker-image fastapi-k8s-demo:local --name fastapi-demo

# Aplicar os manifestos
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/

# Apontar o Deployment para a imagem local e acompanhar o rollout
kubectl -n fastapi-demo set image deployment/fastapi-demo api=fastapi-k8s-demo:local
kubectl -n fastapi-demo rollout status deployment/fastapi-demo

# Acessar o serviço por meio de um port-forward
kubectl -n fastapi-demo port-forward service/fastapi-demo 8080:80
curl http://localhost:8080/
```

O namespace é aplicado primeiro porque os outros manifestos fazem referência a ele. Se um Pod ficar travado, `kubectl -n fastapi-demo describe pod <name>` e `kubectl -n fastapi-demo logs <name>` costumam revelar a causa: uma probe falhando, uma porta errada ou uma imagem que não pode ser baixada.

## Automatizando o pipeline com GitHub Actions

Agora vem a parte que une tudo. O workflow tem três jobs que rodam em sequência: `test`, `build` e `deploy`.

### Preparando o acesso ao cluster

O job de implantação precisa de credenciais para o seu cluster. A abordagem portável mais simples é armazenar um arquivo kubeconfig como um secret criptografado do repositório:

1. Crie no cluster uma ServiceAccount dedicada, com permissões limitadas ao namespace `fastapi-demo` (por meio de um `Role` e um `RoleBinding`).
2. Gere um kubeconfig que use o token dessa ServiceAccount.
3. Codifique-o em Base64 e salve-o em **Settings → Secrets and variables → Actions** como `KUBE_CONFIG`.

```bash
base64 -w0 deploy-kubeconfig.yaml
```

Se você usa um serviço gerenciado como EKS, GKE ou AKS, prefira a action oficial de login do provedor com federação OpenID Connect (OIDC) em vez de credenciais de longa duração. O resto do workflow continua igual.

Garanta também que o cluster consiga baixar a imagem do GHCR: torne o pacote público ou crie um `imagePullSecret` no namespace e referencie-o no Deployment.

### O arquivo do workflow

```yaml
# .github/workflows/deploy.yaml
name: Build and Deploy

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.12"
          cache: pip

      - name: Install dependencies
        run: pip install -r requirements-dev.txt

      - name: Run tests
        run: pytest -q

  build:
    needs: test
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    outputs:
      image: ${{ steps.image.outputs.ref }}
    steps:
      - uses: actions/checkout@v4

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3

      - name: Log in to GitHub Container Registry
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Compute image reference
        id: image
        run: |
          IMAGE="${REGISTRY}/${IMAGE_NAME,,}"
          echo "ref=${IMAGE}:${GITHUB_SHA}" >> "$GITHUB_OUTPUT"
          echo "latest=${IMAGE}:latest" >> "$GITHUB_OUTPUT"

      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: |
            ${{ steps.image.outputs.ref }}
            ${{ steps.image.outputs.latest }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment: production
    concurrency:
      group: production-deploy
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v4

      - name: Set up kubectl
        uses: azure/setup-kubectl@v4

      - name: Configure cluster access
        run: |
          mkdir -p "$HOME/.kube"
          echo "${{ secrets.KUBE_CONFIG }}" | base64 -d > "$HOME/.kube/config"
          chmod 600 "$HOME/.kube/config"

      - name: Render image and version into the manifest
        env:
          IMAGE: ${{ needs.build.outputs.image }}
        run: |
          sed -i "s|image: ghcr.io/your-user/fastapi-k8s-demo:latest|image: ${IMAGE}|" k8s/deployment.yaml
          sed -i "s|value: \"manual\"|value: \"${GITHUB_SHA::7}\"|" k8s/deployment.yaml
          grep -E "image:|value:" k8s/deployment.yaml

      - name: Apply manifests
        run: |
          kubectl apply -f k8s/namespace.yaml
          kubectl apply -f k8s/

      - name: Wait for rollout
        run: |
          if ! kubectl -n fastapi-demo rollout status deployment/fastapi-demo --timeout=180s; then
            echo "Rollout failed, rolling back"
            kubectl -n fastapi-demo rollout undo deployment/fastapi-demo
            exit 1
          fi
```

### Como o workflow funciona

**Gatilhos e controle.** Pull requests executam apenas o job `test`. O job `build` tem uma condição `if` que o restringe a pushes na `main`, e o `deploy` depende do `build`, então nada chega ao cluster a partir de uma branch de funcionalidade.

**Permissões mínimas.** O job `build` declara `packages: write` para que o `GITHUB_TOKEN` fornecido automaticamente possa publicar no GHCR. Nenhum token de acesso pessoal é necessário.

**Tags de imagem imutáveis.** Cada imagem recebe a tag com o SHA completo do commit. Os caminhos do registry precisam estar em minúsculas, então o passo usa a expansão `${VAR,,}` do Bash para deixar `owner/repo` em minúsculas. A tag `latest` também é publicada, mas o cluster sempre executa a tag do SHA, o que significa que você sempre sabe exatamente qual commit está no ar e pode voltar para uma imagem conhecida.

**Cache de build.** `cache-from` e `cache-to` com `type=gha` armazenam as camadas do Docker no cache do GitHub Actions. Enquanto o `requirements.txt` não mudar, a camada de dependências é reaproveitada e os builds terminam muito mais rápido.

**Ambiente protegido.** `environment: production` vincula o job a um environment do GitHub. Nas configurações do repositório, você pode exigir aprovação manual de um revisor, restringir quais branches podem implantar e limitar o secret `KUBE_CONFIG` apenas a esse environment.

**Implantações em série.** O grupo de `concurrency` garante que dois pushes seguidos nunca executem `kubectl` no cluster ao mesmo tempo. Com `cancel-in-progress: false`, uma implantação em andamento termina antes que a próxima comece.

**Renderizando o manifesto.** Antes de aplicar qualquer coisa, dois comandos `sed` substituem a imagem de marcador pela imagem com a tag do SHA e definem `APP_VERSION` como o hash curto do commit. A mudança existe apenas no checkout do runner; o repositório mantém o marcador. Como a imagem final já está no arquivo, um único `kubectl apply` dispara exatamente um rolling update. Se você executar primeiro `kubectl apply` e depois `kubectl set image`, pode acabar com dois rollouts, sendo que o primeiro volta brevemente para a imagem de marcador.

**Rollout e rollback.** O `kubectl apply` mantém o Namespace, o ConfigMap, o Service e o Deployment sincronizados com o repositório. Uma imagem nova ou um `APP_VERSION` diferente mudam o template do Pod, o que dispara o rolling update. O `rollout status` bloqueia até que todos os Pods novos estejam prontos ou o tempo limite expire; em caso de falha, o `rollout undo` devolve o Deployment à revisão anterior e o job é marcado como falho.

> Dica! O `sed` funciona bem para uma única imagem, mas, à medida que o número de manifestos cresce, o Kustomize é uma opção mais limpa: declare a imagem em um `kustomization.yaml`, atualize-a com `kustomize edit set image` (CLI independente do `kustomize`) no workflow e aplique com `kubectl apply -k k8s/`, que já traz o Kustomize embutido.

## Verificando e operando a implantação

Quando o pipeline fica verde, alguns comandos ajudam a confirmar o que está rodando:

```bash
# Qual imagem o Deployment está usando?
kubectl -n fastapi-demo get deployment fastapi-demo \
  -o jsonpath='{.spec.template.spec.containers[0].image}'

# Status e readiness dos Pods
kubectl -n fastapi-demo get pods -l app=fastapi-demo

# Histórico de revisões do Deployment
kubectl -n fastapi-demo rollout history deployment/fastapi-demo

# Acompanhar os logs de todas as réplicas
kubectl -n fastapi-demo logs -l app=fastapi-demo -f --prefix
```

Fazer rollback manualmente também é um único comando, e você pode escolher uma revisão específica do histórico:

```bash
kubectl -n fastapi-demo rollout undo deployment/fastapi-demo
kubectl -n fastapi-demo rollout undo deployment/fastapi-demo --to-revision=3
```

Lembre-se de que o próximo push na `main` vai implantar de novo. Se um commit estiver realmente quebrado, a correção mais limpa é revertê-lo no Git para que o repositório e o cluster voltem a concordar.

### Escalonamento automático

Com os requests de CPU definidos, adicionar um HorizontalPodAutoscaler é simples. Ele exige que o Metrics Server do Kubernetes esteja instalado no cluster:

```yaml
# k8s/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: fastapi-demo
  namespace: fastapi-demo
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: fastapi-demo
  minReplicas: 3
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

Se você adotar um HPA, remova `replicas` do manifesto do Deployment. Caso contrário, cada `kubectl apply` redefine o número de réplicas para três, brigando com o autoscaler.

## Boas práticas e próximos passos

- **Nunca implante `latest`.** Tags mutáveis tornam os rollbacks ambíguos e podem deixar Pods diferentes rodando códigos diferentes. Implante sempre por SHA ou por uma tag de versão semântica.
- **Mantenha as probes leves.** As probes rodam a cada poucos segundos em cada Pod. Elas não devem executar consultas pesadas nem chamar serviços externos lentos.
- **Encerre de forma graciosa.** O Kubernetes envia `SIGTERM` e espera `terminationGracePeriodSeconds` (30 segundos por padrão) antes de matar o container. O Uvicorn conclui as requisições em andamento ao receber `SIGTERM`, então garanta que as requisições longas caibam nessa janela.
- **Escaneie suas imagens.** Adicione um scanner de vulnerabilidades como o Trivy ao job `build`, como mostrado no [artigo sobre GitHub Actions](/pt/posts/github-actions-cicd/), e faça o build falhar em achados críticos.
- **Separe os ambientes.** Adicione um namespace e um environment `staging` que implante automaticamente, e deixe `production` atrás de uma aprovação manual.
- **Considere GitOps.** À medida que o número de serviços cresce, ferramentas como Argo CD ou Flux invertem o modelo: a CI apenas publica imagens e atualiza os manifestos no Git, e um agente dentro do cluster os aplica. Isso remove completamente as credenciais do cluster da CI.

## Conclusão

Levamos um serviço FastAPI do código-fonte até um Deployment do Kubernetes em execução e com autorrecuperação, com um pipeline totalmente automatizado. O Dockerfile gera uma imagem pequena e sem root; os manifestos adicionam health probes, requests de recursos, configurações de segurança e uma estratégia de rolling update sem tempo de inatividade; e o workflow do GitHub Actions une tudo isso ao testar cada mudança, publicar imagens imutáveis no GHCR e implantá-las com rollback automático em caso de falha.

Nenhuma das peças individuais é complicada, mas juntas elas oferecem um processo de implantação repetível, auditável e seguro para rodar muitas vezes por dia. A partir daqui, os próximos passos naturais são usar templates com Kustomize ou Helm, adicionar um ambiente de staging e, com o tempo, migrar para um fluxo GitOps à medida que sua plataforma cresce.

## Recursos

- [Documentação do FastAPI: FastAPI in Containers](https://fastapi.tiangolo.com/deployment/docker/)
- [Documentação do Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Documentação do Kubernetes: Configure Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- [GitHub Docs: Publishing Docker images](https://docs.github.com/en/actions/publishing-packages/publishing-docker-images)
- [GitHub Docs: Using environments for deployment](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment)
- [kind: Kubernetes in Docker](https://kind.sigs.k8s.io/)
