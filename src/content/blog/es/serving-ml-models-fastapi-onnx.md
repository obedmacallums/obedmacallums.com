---
author: Obed Macallums
pubDatetime: 2026-07-07T10:00:00Z
title: "Cómo servir modelos de ML en producción con FastAPI + ONNX"
featured: false
draft: false
tags:
  - fastapi
  - onnx
  - machine-learning
  - python
  - nlp
  - mlops
description: "Aprende a servir modelos de machine learning en producción con FastAPI y ONNX Runtime. Exporta un modelo de NLP de Hugging Face a ONNX, construye un endpoint REST de inferencia, compara su rendimiento con PyTorch nativo y empaqueta el servicio en un contenedor con Docker."
translationOf: "serving-ml-models-fastapi-onnx"
sourceHash: "f32f14488514ff688722c7554c40535f6409a3ade10a7574c469b393cc9e5268"
translatedAt: "2026-12-15T10:26:10.688Z"
---

Entrenar un modelo en un notebook es solo la mitad del trabajo. Lograr que responda solicitudes HTTP reales de forma confiable, rápida y sin arrastrar una instalación de PyTorch de varios gigabytes a cada contenedor es un problema completamente distinto. En este artículo construimos un servicio de inferencia pequeño pero con forma de producción: exportamos un modelo de NLP de Hugging Face a **ONNX**, lo servimos a través de un endpoint de **FastAPI**, comparamos su rendimiento con PyTorch nativo y empaquetamos todo con **Docker**.

## Tabla de contenidos

## Del notebook a producción

Un modelo que funciona en un notebook de Jupyter no tiene ninguna de las restricciones que debe enfrentar un servicio en producción:

- **Latencia**: los usuarios esperan una respuesta en milisegundos, no en segundos.
- **Throughput**: una sola instancia puede necesitar atender muchas solicitudes concurrentes.
- **Huella**: una cadena de herramientas completa de PyTorch + CUDA es grande y lenta en el arranque en frío, lo que afecta el tiempo de inicio de los contenedores y el costo.
- **Estabilidad**: la capa de servicio necesita validación de entradas, errores predecibles y observabilidad.

ONNX y FastAPI abordan estas preocupaciones desde dos ángulos distintos: ONNX optimiza _cómo_ se ejecuta el modelo y FastAPI estructura _cómo_ se expone.

## ¿Por qué ONNX?

**ONNX** (Open Neural Network Exchange) es un formato abierto para representar modelos de machine learning. En lugar de distribuir un modelo de PyTorch junto con todo el runtime de PyTorch, lo exportas una sola vez a un archivo `.onnx` y lo ejecutas con **ONNX Runtime**, un motor de inferencia ligero y altamente optimizado.

Los beneficios prácticos para servir modelos:

- **Portabilidad**: el mismo archivo `.onnx` puede ejecutarse en ONNX Runtime sin importar si el modelo se construyó originalmente con PyTorch, TensorFlow o scikit-learn.
- **Rendimiento**: ONNX Runtime aplica optimizaciones a nivel de grafo (fusión de operadores, plegado de constantes) y puede usar execution providers ajustados para CPU o GPU, lo que a menudo resulta en una latencia menor que la inferencia de PyTorch en modo eager.
- **Runtime más pequeño**: el paquete de Python de ONNX Runtime es considerablemente más liviano que una instalación completa de PyTorch, lo que significa imágenes de Docker más pequeñas y arranques en frío más rápidos.

La contrapartida es un paso de conversión: no todas las capas personalizadas ni todo el flujo de control dinámico se exportan sin problemas, así que vale la pena validar las salidas después de la conversión.

## ¿Por qué FastAPI?

**FastAPI** encaja de forma natural para envolver un modelo como servicio:

- **Soporte asíncrono**: el manejo de solicitudes no se bloquea por I/O, lo cual importa en cuanto agregas logging, métricas o llamadas a otros servicios.
- **Validación con Pydantic**: los esquemas de solicitud y respuesta se declaran como modelos tipados, así que las entradas mal formadas se rechazan antes de llegar al modelo.
- **Documentación automática**: cada endpoint obtiene gratis una interfaz interactiva de Swagger UI, útil tanto para hacer pruebas como para otros equipos que consumen la API.

En conjunto, ONNX resuelve el problema de "hacer que la inferencia sea rápida" y FastAPI resuelve el de "exponerla de forma segura".

## Exportar un modelo de Hugging Face a ONNX

Usaremos `distilbert-base-uncased-finetuned-sst-2-english`, un modelo pequeño de análisis de sentimiento, como ejemplo. La biblioteca [`optimum`](https://huggingface.co/docs/optimum) de Hugging Face ofrece una vía directa de exportación a ONNX.

```bash
pip install "optimum[onnxruntime]" transformers fastapi uvicorn
```

Exporta el modelo con `optimum-cli`:

```bash
optimum-cli export onnx \
  --model distilbert-base-uncased-finetuned-sst-2-english \
  --task text-classification \
  onnx_model/
```

Esto descarga el modelo, lo convierte a ONNX y escribe el resultado (el grafo del modelo, los pesos y los archivos del tokenizador) en `onnx_model/`. Puedes verificar la exportación directamente en Python:

```python
from optimum.onnxruntime import ORTModelForSequenceClassification
from transformers import AutoTokenizer, pipeline

tokenizer = AutoTokenizer.from_pretrained("onnx_model")
model = ORTModelForSequenceClassification.from_pretrained("onnx_model")

classifier = pipeline("text-classification", model=model, tokenizer=tokenizer)
print(classifier("This library made deployment so much easier."))
# [{'label': 'POSITIVE', 'score': 0.9998}]
```

`ORTModelForSequenceClassification` es un reemplazo directo del habitual `AutoModelForSequenceClassification`, con la diferencia de que la inferencia se ejecuta en ONNX Runtime en lugar de PyTorch.

## Construir el endpoint de inferencia con FastAPI

Con el modelo exportado listo, envolverlo en una API es sencillo. Definimos modelos tipados de solicitud/respuesta con Pydantic y cargamos el modelo una sola vez al inicio, no en cada solicitud.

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

Ejecútalo con:

```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

Y llámalo:

```bash
curl -X POST http://localhost:8000/predict \
  -H "Content-Type: application/json" \
  -d '{"text": "FastAPI and ONNX make a great combo."}'
```

```json
{ "label": "POSITIVE", "score": 0.9997 }
```

Como el modelo y el tokenizador se cargan una sola vez al importar el módulo, `/predict` solo paga el costo de la tokenización y de un forward pass, no el de cargar el modelo.

## Benchmark: PyTorch vs ONNX Runtime

Para ver si la conversión valió la pena, podemos comparar el pipeline de ONNX con el pipeline equivalente de PyTorch usando las mismas entradas:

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

En una computadora típica solo con CPU, los resultados se ven más o menos así (tus números variarán según el hardware, el tamaño del batch y la longitud de la secuencia):

| Backend         | Latencia prom. (una sola entrada, CPU) |
| --------------- | -------------------------------------- |
| PyTorch (eager) | ~18 ms                                 |
| ONNX Runtime    | ~9 ms                                  |

ONNX Runtime suele reducir la latencia en CPU casi a la mitad para modelos transformer pequeños como DistilBERT, principalmente gracias a las optimizaciones de grafo y a una ruta de ejecución más eficiente. La diferencia tiende a reducirse en GPU, donde el modo eager de PyTorch ya está cerca de los límites del hardware, pero la menor huella del runtime sigue siendo valiosa para el despliegue.

## Dockerizar el servicio

Para distribuir esto como un servicio portable, empaquetamos en un contenedor la app de FastAPI junto con el modelo ONNX exportado.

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

Constrúyelo y ejecútalo:

```bash
docker build -t sentiment-api .
docker run -p 8000:8000 sentiment-api
```

Como instalamos `optimum[onnxruntime]` en lugar de PyTorch completo, e incluimos en la imagen el modelo ONNX ya exportado en vez de descargarlo y convertirlo al iniciar el contenedor, la imagen resultante es más pequeña y arranca más rápido que un servicio equivalente basado en PyTorch, una diferencia significativa cuando se ejecutan varias réplicas detrás de un balanceador de carga.

## Conclusión

FastAPI y ONNX resuelven problemas complementarios al llevar un modelo del notebook a producción: ONNX Runtime te da un motor de inferencia más liviano y rápido, y FastAPI te da una forma tipada, documentada y lista para async de exponerlo por HTTP. El patrón que mostramos aquí (exportar una vez, cargar una vez al inicio, validar entradas con Pydantic y empaquetar el resultado en un contenedor) escala a la mayoría de los servicios de un solo modelo.

A partir de aquí, los siguientes pasos naturales incluyen el batching dinámico para un mayor throughput, los execution providers de GPU para modelos más grandes y la incorporación de logging estructurado y métricas para tener observabilidad en producción. Cada uno merece su propio análisis a fondo, pero la base anterior es suficiente para llevar un modelo de un experimento en un notebook a un servicio que realmente puedes desplegar.
