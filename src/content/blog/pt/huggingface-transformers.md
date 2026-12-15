---
author: Obed Macallums
pubDatetime: 2026-06-01T10:30:00Z
title: "Introdução ao Hugging Face Transformers"
featured: false
draft: false
tags:
  - huggingface
  - transformers
  - python
  - nlp
  - machine-learning
  - pytorch
description: "Uma introdução prática à biblioteca Hugging Face Transformers. Aprenda a usar a API de alto nível pipeline para tarefas comuns de NLP, entenda tokenizers e modelos e execute um fluxo básico de fine-tuning com o Trainer."
translationOf: "huggingface-transformers"
sourceHash: "7be7eb5b56b752af08f92676719d057aecaa06f41467195696580b03b6f269f9"
translatedAt: "2026-12-15T12:59:33.696Z"
---

A biblioteca **Hugging Face Transformers** se tornou o padrão de fato para trabalhar com modelos de machine learning de ponta, especialmente em Processamento de Linguagem Natural (NLP). Ela oferece uma API unificada para baixar, executar e fazer fine-tuning de milhares de modelos pré-treinados do **Hugging Face Hub**. Neste artigo, exploramos a API de alto nível `pipeline()`, as tarefas de NLP mais comuns, os tokenizers e modelos que as tornam possíveis e um fluxo básico de fine-tuning.

## Índice

## O que é o Hugging Face Transformers?

O **Transformers** é uma biblioteca Python de código aberto que dá acesso a milhares de modelos pré-treinados para texto, visão e áudio. Ela abstrai a complexidade de carregar os pesos dos modelos, tokenizar as entradas e executar a inferência, mas ainda permite descer para níveis mais baixos quando você precisa de controle total.

Duas peças trabalham juntas:

- **A biblioteca Transformers**: o código que define as arquiteturas dos modelos, os tokenizers e os utilitários de treinamento.
- **O Hugging Face Hub**: uma plataforma que hospeda centenas de milhares de modelos e datasets pré-treinados, cada um identificado por um nome como `distilbert-base-uncased-finetuned-sst-2-english`.

A biblioteca se integra com **PyTorch**, TensorFlow e JAX, embora o PyTorch seja o backend mais comum.

## Instalação

Instale a biblioteca com o pip. Normalmente você vai querer um backend de deep learning (PyTorch) e algumas bibliotecas complementares:

```bash
# Core library
pip install transformers

# With PyTorch as the backend (recommended)
pip install transformers torch

# Companion libraries for datasets and accelerated training
pip install datasets accelerate
```

Você pode verificar a instalação executando uma inferência rápida:

```python
from transformers import pipeline

classifier = pipeline("sentiment-analysis")
print(classifier("I love using the Transformers library!"))
```

A primeira execução baixa o modelo padrão e o armazena em cache localmente para uso futuro.

## A API `pipeline()`

A forma mais rápida de começar é a função `pipeline()`. Ela encapsula três etapas — pré-processamento (tokenização), inferência do modelo e pós-processamento — em uma única chamada. Você especifica a **tarefa** e o Hugging Face seleciona um modelo padrão adequado:

```python
from transformers import pipeline

# Create a pipeline for a specific task
classifier = pipeline("sentiment-analysis")

result = classifier("This tutorial is clear and helpful.")
print(result)
# [{'label': 'POSITIVE', 'score': 0.9998}]
```

Você também pode escolher um modelo específico do Hub passando o nome dele:

```python
classifier = pipeline(
    "sentiment-analysis",
    model="distilbert-base-uncased-finetuned-sst-2-english"
)
```

## Tarefas comuns de NLP

A API `pipeline()` oferece suporte a muitas tarefas logo de cara. Aqui está um exemplo para cada uma das mais comuns.

### Análise de sentimento

```python
classifier = pipeline("sentiment-analysis")
print(classifier("The service was slow and disappointing."))
# [{'label': 'NEGATIVE', 'score': 0.9994}]
```

### Reconhecimento de entidades nomeadas (NER)

```python
ner = pipeline("ner", grouped_entities=True)
print(ner("Hugging Face is based in New York City."))
# [{'entity_group': 'ORG', 'word': 'Hugging Face', ...},
#  {'entity_group': 'LOC', 'word': 'New York City', ...}]
```

### Resposta a perguntas

```python
qa = pipeline("question-answering")
result = qa(
    question="Where is the Eiffel Tower located?",
    context="The Eiffel Tower is a landmark located in Paris, France."
)
print(result)
# {'answer': 'Paris, France', 'score': 0.97, ...}
```

### Sumarização

```python
summarizer = pipeline("summarization")
text = """Hugging Face Transformers provides thousands of pretrained
models to perform tasks on different modalities such as text, vision,
and audio. These models can be applied to a wide range of use cases."""
print(summarizer(text, max_length=30, min_length=10))
```

### Tradução

```python
translator = pipeline("translation_en_to_fr")
print(translator("Machine learning is fascinating."))
# [{'translation_text': "L'apprentissage automatique est fascinant."}]
```

### Geração de texto

```python
generator = pipeline("text-generation", model="gpt2")
print(generator("In the future, artificial intelligence will",
                max_length=30, num_return_sequences=1))
```

## Por dentro: tokenizers e modelos

A API `pipeline()` é prática, mas entender os dois componentes que ela esconde — o **tokenizer** e o **modelo** — dá muito mais flexibilidade.

Um **tokenizer** converte texto bruto nos IDs numéricos de tokens que o modelo espera, e faz o caminho inverso. Um **modelo** recebe esses IDs e produz previsões. As classes `AutoTokenizer` e `AutoModel` carregam automaticamente a implementação correta com base no nome do modelo:

```python
from transformers import AutoTokenizer, AutoModelForSequenceClassification
import torch

model_name = "distilbert-base-uncased-finetuned-sst-2-english"

tokenizer = AutoTokenizer.from_pretrained(model_name)
model = AutoModelForSequenceClassification.from_pretrained(model_name)

# Tokenize the input text
inputs = tokenizer("I really enjoyed this movie!", return_tensors="pt")
print(inputs)
# {'input_ids': tensor([[...]]), 'attention_mask': tensor([[...]])}

# Run the model
with torch.no_grad():
    logits = model(**inputs).logits

# Convert logits to predicted label
predicted_class = logits.argmax().item()
print(model.config.id2label[predicted_class])
# POSITIVE
```

É exatamente isso que o pipeline de análise de sentimento faz internamente: tokeniza, executa o modelo e mapeia o logit de maior pontuação de volta para um rótulo legível.

## Fine-tuning básico

Modelos pré-treinados são poderosos, mas muitas vezes você obtém resultados melhores fazendo **fine-tuning** deles com seus próprios dados. A API `Trainer` cuida do loop de treinamento para você. O exemplo abaixo faz o fine-tuning de um modelo para classificação de texto usando um dataset da biblioteca `datasets`.

```python
from datasets import load_dataset
from transformers import (
    AutoTokenizer,
    AutoModelForSequenceClassification,
    TrainingArguments,
    Trainer,
)

# 1. Load a dataset from the Hub
dataset = load_dataset("imdb")

# 2. Load a tokenizer and tokenize the text
model_name = "distilbert-base-uncased"
tokenizer = AutoTokenizer.from_pretrained(model_name)

def tokenize(batch):
    return tokenizer(batch["text"], padding="max_length", truncation=True)

tokenized = dataset.map(tokenize, batched=True)

# Use small subsets to keep the example fast
train_dataset = tokenized["train"].shuffle(seed=42).select(range(1000))
eval_dataset = tokenized["test"].shuffle(seed=42).select(range(500))

# 3. Load the model with a classification head (2 labels)
model = AutoModelForSequenceClassification.from_pretrained(
    model_name, num_labels=2
)

# 4. Define the training arguments
training_args = TrainingArguments(
    output_dir="./results",
    eval_strategy="epoch",
    learning_rate=2e-5,
    per_device_train_batch_size=8,
    num_train_epochs=2,
)

# 5. Create the Trainer and train
trainer = Trainer(
    model=model,
    args=training_args,
    train_dataset=train_dataset,
    eval_dataset=eval_dataset,
)

trainer.train()
```

Depois do treinamento, você pode salvar o modelo ajustado e reutilizá-lo mais tarde — ou enviá-lo ao Hub para compartilhar com outras pessoas:

```python
# Save locally
trainer.save_model("./my-finetuned-model")

# Reload it in a pipeline
from transformers import pipeline
classifier = pipeline("sentiment-analysis", model="./my-finetuned-model")
```

## Conclusão

O Hugging Face Transformers reduz drasticamente a barreira para usar modelos de ponta. A API `pipeline()` permite resolver tarefas comuns de NLP em poucas linhas de código, enquanto `AutoTokenizer` e `AutoModel` oferecem controle detalhado quando você precisa. Quando os modelos pré-treinados não são suficientes, a API `Trainer` torna simples o fine-tuning com seus próprios dados.

A partir daqui, os próximos passos naturais incluem explorar os milhares de modelos do Hub, experimentar tarefas de visão e áudio e combinar o Transformers com o ecossistema PyTorch mais amplo para criar e implantar suas próprias aplicações de machine learning.
