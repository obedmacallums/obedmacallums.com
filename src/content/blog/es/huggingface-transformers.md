---
author: Obed Macallums
pubDatetime: 2026-06-01T10:30:00Z
title: "Introducción a Hugging Face Transformers"
featured: false
draft: false
tags:
  - huggingface
  - transformers
  - python
  - nlp
  - machine-learning
  - pytorch
description: "Una introducción práctica a la biblioteca Hugging Face Transformers. Aprende a usar la API de alto nivel pipeline para tareas comunes de NLP, entiende los tokenizadores y los modelos, y ejecuta un flujo básico de fine-tuning con el Trainer."
translationOf: "huggingface-transformers"
sourceHash: "7be7eb5b56b752af08f92676719d057aecaa06f41467195696580b03b6f269f9"
translatedAt: "2026-12-15T01:51:35.768Z"
---

La biblioteca **Hugging Face Transformers** se ha convertido en el estándar de facto para trabajar con modelos de machine learning de última generación, especialmente en Procesamiento de Lenguaje Natural (NLP). Ofrece una API unificada para descargar, ejecutar y hacer fine-tuning de miles de modelos preentrenados del **Hugging Face Hub**. En este artículo exploramos la API de alto nivel `pipeline()`, las tareas de NLP más comunes, los tokenizadores y modelos que las impulsan, y un flujo básico de fine-tuning.

## Tabla de contenidos

## ¿Qué es Hugging Face Transformers?

**Transformers** es una biblioteca de Python de código abierto que te da acceso a miles de modelos preentrenados para texto, visión y audio. Abstrae la complejidad de cargar los pesos del modelo, tokenizar las entradas y ejecutar la inferencia, y al mismo tiempo te permite bajar a niveles más bajos cuando necesitas control total.

Dos piezas trabajan juntas:

- **La biblioteca Transformers**: el código que define las arquitecturas de los modelos, los tokenizadores y las utilidades de entrenamiento.
- **El Hugging Face Hub**: una plataforma que aloja cientos de miles de modelos y conjuntos de datos preentrenados, cada uno identificado por un nombre como `distilbert-base-uncased-finetuned-sst-2-english`.

La biblioteca se integra con **PyTorch**, TensorFlow y JAX, aunque PyTorch es el backend más común.

## Instalación

Instala la biblioteca con pip. Normalmente vas a querer un backend de deep learning (PyTorch) y un par de bibliotecas complementarias:

```bash
# Biblioteca principal
pip install transformers

# Con PyTorch como backend (recomendado)
pip install transformers torch

# Bibliotecas complementarias para conjuntos de datos y entrenamiento acelerado
pip install datasets accelerate
```

Puedes verificar la instalación ejecutando una inferencia rápida:

```python
from transformers import pipeline

classifier = pipeline("sentiment-analysis")
print(classifier("I love using the Transformers library!"))
```

La primera ejecución descarga el modelo predeterminado y lo guarda en caché localmente para usos futuros.

## La API `pipeline()`

La forma más rápida de empezar es la función `pipeline()`. Envuelve tres pasos —preprocesamiento (tokenización), inferencia del modelo y posprocesamiento— detrás de una sola llamada. Tú especificas la **tarea** y Hugging Face selecciona un modelo predeterminado razonable:

```python
from transformers import pipeline

# Crear un pipeline para una tarea específica
classifier = pipeline("sentiment-analysis")

result = classifier("This tutorial is clear and helpful.")
print(result)
# [{'label': 'POSITIVE', 'score': 0.9998}]
```

También puedes elegir un modelo específico del Hub pasando su nombre:

```python
classifier = pipeline(
    "sentiment-analysis",
    model="distilbert-base-uncased-finetuned-sst-2-english"
)
```

## Tareas comunes de NLP

La API `pipeline()` admite muchas tareas de forma nativa. Aquí tienes un ejemplo para cada una de las más comunes.

### Análisis de sentimiento

```python
classifier = pipeline("sentiment-analysis")
print(classifier("The service was slow and disappointing."))
# [{'label': 'NEGATIVE', 'score': 0.9994}]
```

### Reconocimiento de entidades nombradas (NER)

```python
ner = pipeline("ner", grouped_entities=True)
print(ner("Hugging Face is based in New York City."))
# [{'entity_group': 'ORG', 'word': 'Hugging Face', ...},
#  {'entity_group': 'LOC', 'word': 'New York City', ...}]
```

### Respuesta a preguntas

```python
qa = pipeline("question-answering")
result = qa(
    question="Where is the Eiffel Tower located?",
    context="The Eiffel Tower is a landmark located in Paris, France."
)
print(result)
# {'answer': 'Paris, France', 'score': 0.97, ...}
```

### Resumen de textos

```python
summarizer = pipeline("summarization")
text = """Hugging Face Transformers provides thousands of pretrained
models to perform tasks on different modalities such as text, vision,
and audio. These models can be applied to a wide range of use cases."""
print(summarizer(text, max_length=30, min_length=10))
```

### Traducción

```python
translator = pipeline("translation_en_to_fr")
print(translator("Machine learning is fascinating."))
# [{'translation_text': "L'apprentissage automatique est fascinant."}]
```

### Generación de texto

```python
generator = pipeline("text-generation", model="gpt2")
print(generator("In the future, artificial intelligence will",
                max_length=30, num_return_sequences=1))
```

## Bajo el capó: tokenizadores y modelos

La API `pipeline()` es práctica, pero entender los dos componentes que oculta —el **tokenizador** y el **modelo**— te da mucha más flexibilidad.

Un **tokenizador** convierte el texto sin procesar en los IDs numéricos de tokens que espera un modelo, y viceversa. Un **modelo** toma esos IDs y produce predicciones. Las clases `AutoTokenizer` y `AutoModel` cargan automáticamente la implementación correcta según el nombre del modelo:

```python
from transformers import AutoTokenizer, AutoModelForSequenceClassification
import torch

model_name = "distilbert-base-uncased-finetuned-sst-2-english"

tokenizer = AutoTokenizer.from_pretrained(model_name)
model = AutoModelForSequenceClassification.from_pretrained(model_name)

# Tokenizar el texto de entrada
inputs = tokenizer("I really enjoyed this movie!", return_tensors="pt")
print(inputs)
# {'input_ids': tensor([[...]]), 'attention_mask': tensor([[...]])}

# Ejecutar el modelo
with torch.no_grad():
    logits = model(**inputs).logits

# Convertir los logits en la etiqueta predicha
predicted_class = logits.argmax().item()
print(model.config.id2label[predicted_class])
# POSITIVE
```

Esto es exactamente lo que hace internamente el pipeline de análisis de sentimiento: tokenizar, ejecutar el modelo y asignar el logit con la puntuación más alta a una etiqueta legible para humanos.

## Fine-tuning básico

Los modelos preentrenados son potentes, pero a menudo obtienes mejores resultados haciéndoles **fine-tuning** con tus propios datos. La API `Trainer` se encarga del ciclo de entrenamiento por ti. El siguiente ejemplo hace fine-tuning de un modelo para clasificación de texto usando un conjunto de datos de la biblioteca `datasets`.

```python
from datasets import load_dataset
from transformers import (
    AutoTokenizer,
    AutoModelForSequenceClassification,
    TrainingArguments,
    Trainer,
)

# 1. Cargar un conjunto de datos desde el Hub
dataset = load_dataset("imdb")

# 2. Cargar un tokenizador y tokenizar el texto
model_name = "distilbert-base-uncased"
tokenizer = AutoTokenizer.from_pretrained(model_name)

def tokenize(batch):
    return tokenizer(batch["text"], padding="max_length", truncation=True)

tokenized = dataset.map(tokenize, batched=True)

# Usar subconjuntos pequeños para que el ejemplo sea rápido
train_dataset = tokenized["train"].shuffle(seed=42).select(range(1000))
eval_dataset = tokenized["test"].shuffle(seed=42).select(range(500))

# 3. Cargar el modelo con una cabeza de clasificación (2 etiquetas)
model = AutoModelForSequenceClassification.from_pretrained(
    model_name, num_labels=2
)

# 4. Definir los argumentos de entrenamiento
training_args = TrainingArguments(
    output_dir="./results",
    eval_strategy="epoch",
    learning_rate=2e-5,
    per_device_train_batch_size=8,
    num_train_epochs=2,
)

# 5. Crear el Trainer y entrenar
trainer = Trainer(
    model=model,
    args=training_args,
    train_dataset=train_dataset,
    eval_dataset=eval_dataset,
)

trainer.train()
```

Después del entrenamiento, puedes guardar el modelo ajustado y reutilizarlo más tarde, o subirlo al Hub para compartirlo con otras personas:

```python
# Guardar localmente
trainer.save_model("./my-finetuned-model")

# Volver a cargarlo en un pipeline
from transformers import pipeline
classifier = pipeline("sentiment-analysis", model="./my-finetuned-model")
```

## Conclusión

Hugging Face Transformers reduce drásticamente la barrera de entrada para usar modelos de última generación. La API `pipeline()` te permite resolver tareas comunes de NLP en unas pocas líneas de código, mientras que `AutoTokenizer` y `AutoModel` te dan un control detallado cuando lo necesitas. Cuando los modelos preentrenados no son suficientes, la API `Trainer` hace que el fine-tuning con tus propios datos sea sencillo.

A partir de aquí, los siguientes pasos naturales incluyen explorar los miles de modelos del Hub, experimentar con tareas de visión y audio, y combinar Transformers con el ecosistema más amplio de PyTorch para construir y desplegar tus propias aplicaciones de machine learning.
