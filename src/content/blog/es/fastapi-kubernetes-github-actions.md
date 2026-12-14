---
author: Obed Macallums
pubDatetime: 2026-11-19T12:35:30Z
title: "Desplegar una aplicación FastAPI en Kubernetes con GitHub Actions"
featured: false
draft: false
tags:
  - fastapi
  - kubernetes
  - docker
  - cicd
  - devops
  - github
description: "Construye un pipeline de despliegue de punta a punta para un servicio FastAPI. Conteneriza la app con un Dockerfile liviano, escribe manifiestos de Kubernetes listos para producción con health probes, límites de recursos y ConfigMaps, y automatiza las pruebas, la publicación de imágenes en GitHub Container Registry y los rolling updates con GitHub Actions."
translationOf: "fastapi-kubernetes-github-actions"
sourceHash: "2b0214a60cf71e254487c2ff8530404af12fc86260eb81bc5ed0cc6986ba8d58"
translatedAt: "2026-12-14T18:34:10.316Z"
---

Escribir un servicio FastAPI es la parte fácil. Lograr que cada commit en `main` se pruebe, se empaquete en una imagen inmutable y se despliegue en un clúster de Kubernetes sin tiempo de inactividad es donde la mayoría de los proyectos empiezan a acumular scripts de shell y conocimiento que solo vive en la cabeza de algunas personas. En este artículo construimos ese camino de punta a punta: una pequeña app de **FastAPI**, una imagen de **Docker**, un conjunto de manifiestos de **Kubernetes** con health probes y límites de recursos, y un pipeline de **GitHub Actions** que prueba, construye, publica y despliega cada cambio automáticamente.

## Tabla de contenidos

## Qué vamos a construir

Los artículos anteriores de este blog cubrieron cada pieza por separado: [los fundamentos de FastAPI](/es/posts/introduction-to-fastapi/), [los conceptos básicos de Kubernetes](/es/posts/introduction-to-kubernetes/), [los workflows de GitHub Actions](/es/posts/github-actions-cicd/) y [la orquestación local con Docker Compose](/es/posts/docker-compose-guide/). Aquí los conectamos en un único pipeline de entrega:

1. Un desarrollador hace push a `main` (o abre un pull request).
2. GitHub Actions ejecuta la suite de pruebas con `pytest`.
3. Si las pruebas pasan en `main`, el workflow construye una imagen de Docker y la publica en **GitHub Container Registry (GHCR)**, etiquetada con el SHA del commit.
4. El workflow actualiza el Deployment de Kubernetes a esa imagen exacta y espera a que termine el rollout.
5. Kubernetes realiza un rolling update y solo envía tráfico a los nuevos Pods cuando su readiness probe responde correctamente.

La estructura final del repositorio se ve así:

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

## La aplicación FastAPI

La aplicación es pequeña a propósito, pero incluye las dos cosas que Kubernetes necesita de cualquier servicio: un endpoint de **liveness** ("¿el proceso está vivo?") y uno de **readiness** ("¿puede aceptar tráfico en este momento?"). Además, lee su configuración desde variables de entorno, de modo que la misma imagen puede ejecutarse en cualquier entorno.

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
    """Liveness probe: el proceso está activo y el event loop responde."""
    return {"status": "ok"}


@app.get("/readyz")
def readyz():
    """Readiness probe: las dependencias (BD, caché, modelos) están listas.

    En un servicio real, verifica aquí tus conexiones y devuelve un 503
    cuando la app todavía no puede atender solicitudes.
    """
    return {"status": "ready"}


@app.post("/items")
def create_item(item: Item):
    return {"name": item.name, "price_with_tax": round(item.price * 1.19, 2)}
```

Mantener separados liveness y readiness es importante. Si la base de datos se cae, quieres que falle la readiness probe para que Kubernetes deje de enviar tráfico al Pod, pero **no** quieres que falle la liveness probe, porque reiniciar el contenedor no arreglaría la base de datos.

### Dependencias

Separa las dependencias de ejecución de las de desarrollo para que la imagen de producción siga siendo pequeña:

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

`httpx` es necesario para el `TestClient` de FastAPI.

### Pruebas

El pipeline se negará a desplegar cualquier cosa que no pase estas pruebas:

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

Ejecútalas localmente antes de seguir:

```bash
pip install -r requirements-dev.txt
pytest -q
uvicorn app.main:app --reload
```

## Contenerizar el servicio

Un buen Dockerfile para Kubernetes tiene tres propiedades: es pequeño, se ejecuta con un usuario sin privilegios de root e inicia el servidor directamente (para que señales como `SIGTERM` lleguen a Uvicorn y pueda apagarse de forma ordenada durante los rolling updates).

```dockerfile
# Dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Instalar primero las dependencias para aprovechar el caché de capas
COPY requirements.txt .
RUN pip install -r requirements.txt

# Copiar el código de la aplicación
COPY app ./app

# Crear un usuario sin privilegios y cambiar a él
RUN useradd --create-home --uid 10001 appuser
USER 10001

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

Algunas decisiones deliberadas:

- **Un proceso de Uvicorn por contenedor.** En Kubernetes, el escalado horizontal se hace agregando Pods, no agregando workers dentro de un contenedor. Así el uso de memoria es predecible y los límites de recursos tienen sentido.
- **`CMD` en forma exec.** Usar la forma de arreglo JSON hace que Uvicorn se ejecute como PID 1 y reciba directamente las señales de terminación.
- **`USER` numérico.** Usar un UID le permite a Kubernetes verificar la opción de seguridad `runAsNonRoot` que agregaremos más adelante.

Agrega un `.dockerignore` para que las pruebas, el historial de Git y los entornos virtuales locales nunca terminen dentro de la imagen:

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

Constrúyela y ejecútala localmente para asegurarte de que funciona:

```bash
docker build -t fastapi-k8s-demo:local .
docker run --rm -p 8000:8000 -e GREETING=Hola fastapi-k8s-demo:local
curl http://localhost:8000/
```

## Escribir los manifiestos de Kubernetes

Mantendremos los manifiestos como YAML plano en el directorio `k8s/`. Herramientas como Helm o Kustomize valen la pena más adelante, pero los manifiestos planos dejan a la vista cada pieza en movimiento.

### Namespace

Aislar la aplicación en su propio namespace simplifica los permisos y la limpieza:

```yaml
# k8s/namespace.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: fastapi-demo
```

### ConfigMap

La configuración que no es secreta vive en un ConfigMap y se inyecta como variables de entorno:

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

Para valores sensibles (contraseñas de bases de datos, API keys), usa un `Secret` y referéncialo de la misma forma con `secretRef`.

### Deployment

En el Deployment está la mayor parte de lo que hace que el servicio esté listo para producción:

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

Qué hace cada bloque:

- **`strategy.rollingUpdate`**: con `maxUnavailable: 0` y `maxSurge: 1`, Kubernetes crea un Pod nuevo, espera a que esté listo y solo entonces termina uno antiguo. La capacidad nunca baja de tres réplicas durante un despliegue.
- **`readinessProbe`**: un Pod se agrega a los endpoints del Service solo después de que `/readyz` devuelve un estado exitoso. Esto es lo que hace que el rolling update no tenga tiempo de inactividad.
- **`livenessProbe`**: si `/healthz` falla tres veces seguidas, el kubelet reinicia el contenedor.
- **`resources`**: los requests le indican al scheduler cuánta capacidad reservar; el límite de memoria protege al nodo de un proceso descontrolado. No definir un límite de CPU evita el throttling de CPU, una elección común y razonable para APIs sensibles a la latencia.
- **`securityContext`**: el contenedor se ejecuta con un usuario sin privilegios de root y un sistema de archivos de solo lectura. Como nuestra app no escribe nada en disco (`PYTHONDONTWRITEBYTECODE=1`), esto funciona sin cambios.
- **`image`**: la etiqueta `latest` aquí es solo un marcador para el primer apply. El pipeline siempre la reemplazará por una imagen inmutable etiquetada con el SHA.

### Service

El Service les da a los Pods un nombre DNS estable y balancea la carga entre las réplicas listas:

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

`ClusterIP` mantiene el servicio interno. Para exponerlo públicamente, cambia el tipo a `LoadBalancer` en un proveedor de nube o pon un Ingress delante.

## Probar los manifiestos localmente con kind

Antes de configurar la CI, valida los manifiestos contra un clúster real. [kind](https://kind.sigs.k8s.io/) ejecuta Kubernetes dentro de contenedores de Docker y es ideal para esto:

```bash
# Crear un clúster local
kind create cluster --name fastapi-demo

# Cargar la imagen construida localmente en los nodos del clúster
docker build -t fastapi-k8s-demo:local .
kind load docker-image fastapi-k8s-demo:local --name fastapi-demo

# Aplicar los manifiestos
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/

# Apuntar el Deployment a la imagen local y seguir el rollout
kubectl -n fastapi-demo set image deployment/fastapi-demo api=fastapi-k8s-demo:local
kubectl -n fastapi-demo rollout status deployment/fastapi-demo

# Acceder al servicio mediante un port-forward
kubectl -n fastapi-demo port-forward service/fastapi-demo 8080:80
curl http://localhost:8080/
```

El namespace se aplica primero porque los demás manifiestos lo referencian. Si un Pod se queda atascado, `kubectl -n fastapi-demo describe pod <name>` y `kubectl -n fastapi-demo logs <name>` suelen revelar la causa: una probe que falla, un puerto incorrecto o una imagen que no se puede descargar.

## Automatizar el pipeline con GitHub Actions

Ahora viene la parte que une todo. El workflow tiene tres jobs que se ejecutan en secuencia: `test`, `build` y `deploy`.

### Preparar el acceso al clúster

El job de despliegue necesita credenciales para tu clúster. El enfoque portable más simple es guardar un archivo kubeconfig como secreto cifrado del repositorio:

1. Crea en el clúster una ServiceAccount dedicada con permisos limitados al namespace `fastapi-demo` (mediante un `Role` y un `RoleBinding`).
2. Genera un kubeconfig que use el token de esa ServiceAccount.
3. Codifícalo en Base64 y guárdalo en **Settings → Secrets and variables → Actions** como `KUBE_CONFIG`.

```bash
base64 -w0 deploy-kubeconfig.yaml
```

Si usas un servicio administrado como EKS, GKE o AKS, prefiere la action oficial de inicio de sesión del proveedor con federación OpenID Connect (OIDC) en lugar de credenciales de larga duración. El resto del workflow se mantiene igual.

Asegúrate también de que el clúster pueda descargar la imagen de GHCR: haz público el paquete o crea un `imagePullSecret` en el namespace y referéncialo desde el Deployment.

### El archivo del workflow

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

### Cómo funciona el workflow

**Disparadores y control de acceso.** Los pull requests solo ejecutan el job `test`. El job `build` tiene una condición `if` que lo limita a los push en `main`, y `deploy` depende de `build`, así que nada llega al clúster desde una rama de funcionalidad.

**Permisos mínimos.** El job `build` declara `packages: write` para que el `GITHUB_TOKEN` provisto automáticamente pueda publicar en GHCR. No se necesita un token de acceso personal.

**Etiquetas de imagen inmutables.** Cada imagen se etiqueta con el SHA completo del commit. Las rutas del registro deben estar en minúsculas, así que el paso usa la expansión `${VAR,,}` de Bash para pasar `owner/repo` a minúsculas. También se publica la etiqueta `latest`, pero el clúster siempre ejecuta la etiqueta con el SHA, lo que significa que siempre puedes saber exactamente qué commit está en producción y volver a una imagen conocida.

**Caché de builds.** `cache-from` y `cache-to` con `type=gha` guardan las capas de Docker en el caché de GitHub Actions. Mientras `requirements.txt` no cambie, la capa de dependencias se reutiliza y los builds terminan mucho más rápido.

**Entorno protegido.** `environment: production` vincula el job a un environment de GitHub. En la configuración del repositorio puedes exigir la aprobación manual de un revisor, restringir qué ramas pueden desplegar y limitar el secreto `KUBE_CONFIG` solo a ese environment.

**Despliegues en serie.** El grupo de `concurrency` garantiza que dos push seguidos nunca ejecuten `kubectl` contra el clúster al mismo tiempo. Con `cancel-in-progress: false`, un despliegue en curso termina antes de que empiece el siguiente.

**Renderizar el manifiesto.** Antes de aplicar nada, dos comandos `sed` reemplazan la imagen de marcador por la imagen etiquetada con el SHA y asignan a `APP_VERSION` el hash corto del commit. El cambio solo existe en el checkout del runner; el repositorio conserva el marcador. Como la imagen final ya está en el archivo, un único `kubectl apply` dispara exactamente un rolling update. Si ejecutas primero `kubectl apply` y después `kubectl set image`, puedes obtener dos rollouts, y el primero vuelve brevemente a la imagen de marcador.

**Rollout y rollback.** `kubectl apply` mantiene el Namespace, el ConfigMap, el Service y el Deployment sincronizados con el repositorio. Una imagen nueva o un `APP_VERSION` distinto cambian la plantilla del Pod, lo que dispara el rolling update. `rollout status` se bloquea hasta que todos los Pods nuevos estén listos o se agote el tiempo; si falla, `rollout undo` devuelve el Deployment a la revisión anterior y el job se marca como fallido.

> ¡Consejo! `sed` funciona bien para una sola imagen, pero a medida que crece la cantidad de manifiestos, Kustomize es una opción más limpia: declara la imagen en un `kustomization.yaml`, actualízala con `kustomize edit set image` (CLI independiente de `kustomize`) en el workflow y aplica con `kubectl apply -k k8s/`, que trae Kustomize integrado.

## Verificar y operar el despliegue

Cuando el pipeline está en verde, algunos comandos te ayudan a confirmar qué se está ejecutando:

```bash
# ¿Qué imagen está usando el Deployment?
kubectl -n fastapi-demo get deployment fastapi-demo \
  -o jsonpath='{.spec.template.spec.containers[0].image}'

# Estado y readiness de los Pods
kubectl -n fastapi-demo get pods -l app=fastapi-demo

# Historial de revisiones del Deployment
kubectl -n fastapi-demo rollout history deployment/fastapi-demo

# Ver en vivo los logs de todas las réplicas
kubectl -n fastapi-demo logs -l app=fastapi-demo -f --prefix
```

Hacer un rollback manual también es un solo comando, y puedes apuntar a una revisión específica del historial:

```bash
kubectl -n fastapi-demo rollout undo deployment/fastapi-demo
kubectl -n fastapi-demo rollout undo deployment/fastapi-demo --to-revision=3
```

Recuerda que el siguiente push a `main` volverá a desplegar. Si un commit está realmente roto, la solución más limpia es revertirlo en Git para que el repositorio y el clúster vuelvan a coincidir.

### Escalado automático

Con los requests de CPU definidos, agregar un HorizontalPodAutoscaler es sencillo. Requiere que el Metrics Server de Kubernetes esté instalado en el clúster:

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

Si adoptas un HPA, quita `replicas` del manifiesto del Deployment. De lo contrario, cada `kubectl apply` restablece la cantidad de réplicas a tres y compite con el autoscaler.

## Buenas prácticas y próximos pasos

- **Nunca despliegues `latest`.** Las etiquetas mutables vuelven ambiguos los rollbacks y pueden dejar Pods distintos ejecutando código distinto. Despliega siempre por SHA o por una etiqueta de versión semántica.
- **Mantén las probes livianas.** Las probes se ejecutan cada pocos segundos en cada Pod. No deberían ejecutar consultas pesadas ni llamar a servicios externos lentos.
- **Maneja el apagado de forma ordenada.** Kubernetes envía `SIGTERM` y espera `terminationGracePeriodSeconds` (30 segundos por defecto) antes de matar el contenedor. Uvicorn termina las solicitudes en curso al recibir `SIGTERM`, así que asegúrate de que las solicitudes largas quepan en ese margen.
- **Escanea tus imágenes.** Agrega un escáner de vulnerabilidades como Trivy al job `build`, como se muestra en el [artículo sobre GitHub Actions](/es/posts/github-actions-cicd/), y haz que el build falle ante hallazgos críticos.
- **Separa los entornos.** Agrega un namespace y un environment `staging` que se despliegue automáticamente, y deja `production` detrás de una aprobación manual.
- **Considera GitOps.** A medida que crece la cantidad de servicios, herramientas como Argo CD o Flux invierten el modelo: la CI solo publica imágenes y actualiza los manifiestos en Git, y un agente dentro del clúster los aplica. Esto elimina por completo las credenciales del clúster de la CI.

## Conclusión

Llevamos un servicio FastAPI desde el código fuente hasta un Deployment de Kubernetes en ejecución y con autorreparación, con un pipeline totalmente automatizado. El Dockerfile produce una imagen pequeña y sin privilegios de root; los manifiestos agregan health probes, requests de recursos, opciones de seguridad y una estrategia de rolling update sin tiempo de inactividad; y el workflow de GitHub Actions une todo al probar cada cambio, publicar imágenes inmutables en GHCR y desplegarlas con rollback automático en caso de falla.

Ninguna de las piezas por separado es complicada, pero juntas te dan un proceso de despliegue repetible, auditable y seguro de ejecutar muchas veces al día. A partir de aquí, los próximos pasos naturales son usar plantillas con Kustomize o Helm, agregar un entorno de staging y, con el tiempo, pasar a un flujo de trabajo GitOps a medida que crece tu plataforma.

## Recursos

- [Documentación de FastAPI: FastAPI in Containers](https://fastapi.tiangolo.com/deployment/docker/)
- [Documentación de Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Documentación de Kubernetes: Configure Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- [GitHub Docs: Publishing Docker images](https://docs.github.com/en/actions/publishing-packages/publishing-docker-images)
- [GitHub Docs: Using environments for deployment](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment)
- [kind: Kubernetes in Docker](https://kind.sigs.k8s.io/)
