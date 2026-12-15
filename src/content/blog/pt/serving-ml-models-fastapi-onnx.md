---
author: Obed Macallums
pubDatetime: 2026-07-07T10:00:00Z
title: "Servindo modelos de ML em produção com FastAPI + ONNX"
featured: false
draft: false
tags:
  - fastapi
  - onnx
  - machine-learning
  - python
  - nlp
  - mlops
description: "Aprenda a servir modelos de machine learning em produção usando FastAPI e ONNX Runtime. Exporte um modelo de NLP do Hugging Face para ONNX, crie um endpoint REST de inferência, compare o desempenho com o PyTorch nativo e coloque o serviço em um contêiner com Docker."
translationOf: "serving-ml-models-fastapi-onnx"
sourceHash: "f32f14488514ff688722c7554c40535f6409a3ade10a7574c469b393cc9e5268"
translatedAt: "2026-12-15T10:26:10.688Z"
---

Treinar um modelo em um notebook é só metade do trabalho. Fazer com que ele responda a requisições HTTP reais de forma confiável, rápida e sem arrastar uma instalação de vários gigabytes do PyTorch para dentro de cada contêiner é um problema completamente diferente. Neste artigo, construímos um serviço de inferência pequeno, mas com cara de produção: exportamos um modelo de NLP do Hugging Face para **ONNX**, o servimos por meio de um endpoint **FastAPI**, comparamos seu desempenho com o PyTorch nativo e empacotamos tudo com **Docker**.

## Índice

## Do notebook para a produção

Um modelo que funciona em um notebook Jupyter não enfrenta nenhuma das restrições com as quais um serviço em produção precisa lidar:

- **Latência**: os usuários esperam uma resposta em milissegundos, não em segundos.
- **Vazão (throughput)**: uma única instância pode precisar lidar com muitas requisições simultâneas.
- **Footprint**: uma toolchain completa de PyTorch + CUDA é grande e lenta no cold start, o que prejudica o tempo de inicialização e o custo dos contêineres.
- **Estabilidade**: a camada de serving precisa de validação de entrada, erros previsíveis e observabilidade.

ONNX e FastAPI atacam essas questões por dois ângulos diferentes: o ONNX otimiza _como_ o modelo é executado, e o FastAPI estrutura _como_ ele é exposto.

## Por que ONNX?

**ONNX** (Open Neural Network Exchange) é um formato aberto para representar modelos de machine learning. Em vez de distribuir um modelo PyTorch junto com todo o runtime do PyTorch, você o exporta uma vez para um arquivo `.onnx` e o executa com o **ONNX Runtime**, um mecanismo de inferência leve e altamente otimizado.

Os benefícios práticos para o serving:

- **Portabilidade**: o mesmo arquivo `.onnx` pode rodar no ONNX Runtime independentemente de o modelo ter sido criado originalmente com PyTorch, TensorFlow ou scikit-learn.
- **Desempenho**: o ONNX Runtime aplica otimizações no nível do grafo (fusão de operadores, constant folding) e pode usar execution providers ajustados para CPU ou GPU, o que muitas vezes resulta em latência menor do que a inferência do PyTorch em modo eager.
- **Runtime menor**: o pacote Python do ONNX Runtime é consideravelmente mais leve do que uma instalação completa do PyTorch, o que significa imagens Docker menores e cold starts mais rápidos.

A contrapartida é uma etapa de conversão: nem toda camada personalizada ou fluxo de controle dinâmico é exportado sem problemas, então vale a pena validar as saídas após a conversão.

## Por que FastAPI?

O **FastAPI** se encaixa naturalmente para encapsular um modelo como serviço:

- **Suporte assíncrono**: o tratamento das requisições não fica bloqueado em I/O, o que faz diferença assim que você adiciona logs, métricas ou chamadas a outros serviços.
- **Validação com Pydantic**: os schemas de requisição e resposta são declarados como modelos tipados, então entradas malformadas são rejeitadas antes de chegarem ao modelo.
- **Documentação automática**: cada endpoint ganha uma Swagger UI interativa de graça, o que é útil tanto para testes quanto para outras equipes que consomem a API.

Juntos, o ONNX resolve o problema de "tornar a inferência rápida" e o FastAPI resolve o problema de "expô-la com segurança".

## Exportando um modelo do Hugging Face para ONNX

Vamos usar o `distilbert-base-uncased-finetuned-sst-2-english`, um pequeno modelo de análise de sentimentos, como exemplo. A biblioteca [`optimum`](https://huggingface.co/docs/optimum) do Hugging Face oferece um caminho direto de exportação para ONNX.

```bash
pip install "optimum[onnxruntime]" transformers fastapi uvicorn
```

Exporte o modelo com o `optimum-cli`:

```bash
optimum-cli export onnx \
  --model distilbert-base-uncased-finetuned-sst-2-english \
  --task text-classification \
  onnx_model/
```

Isso baixa o modelo, converte-o para ONNX e grava o resultado (grafo do modelo, pesos e arquivos do tokenizer) em `onnx_model/`. Você pode verificar a exportação diretamente em Python:

```python
from optimum.onnxruntime import ORTModelForSequenceClassification
from transformers import AutoTokenizer, pipeline

tokenizer = AutoTokenizer.from_pretrained("onnx_model")
model = ORTModelForSequenceClassification.from_pretrained("onnx_model")

classifier = pipeline("text-classification", model=model, tokenizer=tokenizer)
print(classifier("This library made deployment so much easier."))
# [{'label': 'POSITIVE', 'score': 0.9998}]
```

`ORTModelForSequenceClassification` é um substituto direto do habitual `AutoModelForSequenceClassification`, com a diferença de que a inferência roda no ONNX Runtime em vez do PyTorch.

## Construindo o endpoint de inferência com FastAPI

Com o modelo exportado pronto, encapsulá-lo em uma API é simples. Definimos modelos tipados de requisição/resposta com Pydantic e carregamos o modelo uma única vez na inicialização, não a cada requisição.

```python
# main.py
from fastapi import FastAPI
from pydantic import BaseModel
from optimum.onnxruntime import ORTModelForSequenceClassification
from transformers import AutoTokenizer, pipeline

MODEL_DIR = "onnx_model"

tokenizer = AutoTokenizer.from_pretrained(MODEL_DIR)
model = ORTModelForSequenceClassification.from_pretrained(MODEL_DIR)
classifier = pipeline("text-classification", model=model, tokenizer=tokenizer)

app = FastAPI(title="Sentiment Analysis API")


class TextInput(BaseModel):
    text: str


class Prediction(BaseModel):
    label: str
    score: float


@app.post("/predict", response_model=Prediction)
def predict(payload: TextInput) -> Prediction:
    result = classifier(payload.text)[0]
    return Prediction(label=result["label"], score=result["score"])


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
```

Execute com:

```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

E faça uma chamada:

```bash
curl -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d '{"text": "FastAPI and ONNX make a great combo."}'
```

```json
{ "label": "POSITIVE", "score": 0.9997 }
```

Como o modelo e o tokenizer são carregados uma única vez no momento da importação, o `/predict` paga apenas o custo da tokenização e de um forward pass, não o do carregamento do modelo.

## Benchmark: PyTorch vs ONNX Runtime

Para ver se a conversão valeu a pena, podemos comparar o pipeline ONNX com o pipeline PyTorch equivalente usando as mesmas entradas:

```python
import time
from transformers import AutoModelForSequenceClassification, AutoTokenizer, pipeline
from optimum.onnxruntime import ORTModelForSequenceClassification

MODEL_NAME = "distilbert-base-uncased-finetuned-sst-2-english"
text = "Benchmarking inference performance is essential before shipping to production."
n_runs = 50

def benchmark(clf, n=n_runs):
    clf(text)  # warm-up run, excluded from timing
    start = time.perf_counter()
    for _ in range(n):
        clf(text)
    elapsed = time.perf_counter() - start
    return (elapsed / n) * 1000  # ms per inference

tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME)

pt_model = AutoModelForSequenceClassification.from_pretrained(MODEL_NAME)
pt_classifier = pipeline("text-classification", model=pt_model, tokenizer=tokenizer)

onnx_model = ORTModelForSequenceClassification.from_pretrained(
    "onnx_model"
)
onnx_classifier = pipeline("text-classification", model=onnx_model, tokenizer=tokenizer)

print(f"PyTorch:  {benchmark(pt_classifier):.2f} ms/inference")
print(f"ONNX:     {benchmark(onnx_classifier):.2f} ms/inference")
```

Em uma máquina típica só com CPU, os resultados ficam mais ou menos assim (seus números vão variar conforme o hardware, o tamanho do batch e o comprimento da sequência):

| Backend         | Latência média (entrada única, CPU) |
| --------------- | ----------------------------------- |
| PyTorch (eager) | ~18 ms                              |
| ONNX Runtime    | ~9 ms                               |

O ONNX Runtime costuma reduzir a latência em CPU quase pela metade para modelos transformer pequenos como o DistilBERT, principalmente graças às otimizações de grafo e a um caminho de execução mais enxuto. A diferença tende a diminuir em GPU, onde o modo eager do PyTorch já está próximo dos limites do hardware, mas o footprint menor do runtime continua sendo valioso para o deploy.

## Colocando o serviço em um contêiner Docker

Para distribuir isso como um serviço portátil, colocamos o app FastAPI em um contêiner junto com o modelo ONNX exportado.

```dockerfile
# Dockerfile
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY onnx_model/ ./onnx_model/
COPY main.py .

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
```

```text
# requirements.txt
fastapi
uvicorn[standard]
optimum[onnxruntime]
transformers
```

Faça o build e execute:

```bash
docker build -t sentiment-api .
docker run -p 8000:8000 sentiment-api
```

Como instalamos o `optimum[onnxruntime]` em vez do PyTorch completo, e incluímos na imagem o modelo ONNX já exportado em vez de baixá-lo e convertê-lo na inicialização do contêiner, a imagem resultante é menor e inicia mais rápido do que um serviço equivalente baseado em PyTorch — uma diferença significativa quando você roda várias réplicas atrás de um load balancer.

## Conclusão

FastAPI e ONNX resolvem problemas complementares ao levar um modelo do notebook para a produção: o ONNX Runtime oferece um mecanismo de inferência mais leve e rápido, e o FastAPI oferece uma forma tipada, documentada e pronta para async de expô-lo via HTTP. O padrão mostrado aqui — exportar uma vez, carregar uma vez na inicialização, validar as entradas com Pydantic e colocar o resultado em um contêiner — escala para a maioria dos serviços de um único modelo.

A partir daqui, os próximos passos naturais incluem batching dinâmico para maior vazão, execution providers de GPU para modelos maiores e a adição de logs estruturados e métricas para observabilidade em produção. Esses temas merecem um aprofundamento próprio, mas a base acima já é suficiente para levar um modelo de um experimento em notebook a um serviço que você pode de fato colocar em produção.
