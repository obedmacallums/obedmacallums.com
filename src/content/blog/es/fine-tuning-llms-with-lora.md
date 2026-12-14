---
author: Obed Macallums
pubDatetime: 2026-06-28T10:00:00Z
title: "Fine-tuning de LLMs con LoRA: una guía práctica"
featured: false
draft: false
tags:
  - python
  - machine-learning
  - llm
  - lora
  - peft
  - huggingface
  - fine-tuning
description: "Una guía práctica para hacer fine-tuning de Modelos de Lenguaje Grandes con LoRA (Low-Rank Adaptation). Aprende cómo funciona el fine-tuning eficiente en parámetros, por qué reduce drásticamente el cómputo y la memoria, y cómo implementarlo de principio a fin con Hugging Face PEFT y Transformers, incluyendo QLoRA para GPUs de consumo."
translationOf: "fine-tuning-llms-with-lora"
sourceHash: "5e52ea7079265b4a99aa4bf5a741a4f8abfacb0a7e95596abf4827f8751729a9"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Hacer fine-tuning de un Modelo de Lenguaje Grande (LLM) solía implicar actualizar miles de millones de parámetros, un esfuerzo que exigía costosos clústeres con múltiples GPUs y terabytes de memoria. **LoRA (Low-Rank Adaptation)** cambia esa ecuación. Al congelar el modelo original y entrenar solo un pequeño conjunto de parámetros nuevos, LoRA hace posible especializar modelos enormes en una sola GPU. En esta guía exploramos cómo funciona LoRA, por qué es tan eficiente y cómo implementarlo de principio a fin con las bibliotecas `peft` y `transformers` de Hugging Face.

## Tabla de contenidos

## ¿Qué es el fine-tuning?

Los LLMs preentrenados como Llama, Mistral o los modelos estilo GPT aprenden patrones generales del lenguaje a partir de corpus enormes. El **fine-tuning** adapta ese conocimiento general a una tarea o dominio específico, por ejemplo la clasificación de documentos legales, las respuestas de atención al cliente o la generación de código con un estilo particular.

El **fine-tuning completo** tradicional actualiza cada peso del modelo. Para un modelo de 7 mil millones de parámetros esto implica:

- Almacenar los estados del optimizador (a menudo 2 veces el tamaño del modelo en memoria).
- Mantener los gradientes de cada parámetro.
- Producir una copia completa del modelo por cada tarea que entrenes.

Esto se vuelve poco práctico muy rápido. Un solo modelo de 7B en precisión de 16 bits ya necesita alrededor de 14 GB solo para almacenar los pesos, y el fine-tuning completo puede llevar los requisitos de memoria por encima de 60-80 GB. Este es el problema que resuelven los métodos de **fine-tuning eficiente en parámetros (PEFT)**, y LoRA es el más popular entre ellos.

## Cómo funciona LoRA

LoRA se basa en una observación simple pero poderosa: las **actualizaciones de pesos** aprendidas durante el fine-tuning tienen un **rango intrínseco** bajo. En otras palabras, el cambio aplicado a una matriz de pesos grande se puede aproximar bien mediante el producto de dos matrices mucho más pequeñas.

Considera una matriz de pesos preentrenada `W` de forma `(d, k)`. En lugar de actualizar `W` directamente, LoRA la congela y aprende una actualización aditiva `ΔW` expresada como una descomposición de bajo rango:

```text
W_new = W + ΔW = W + (B · A)
```

Donde:

- `A` tiene forma `(r, k)`
- `B` tiene forma `(d, r)`
- `r` es el **rango**, y `r << min(d, k)`

Solo se entrenan `A` y `B`, mientras que `W` permanece congelada. Como `r` es pequeño (normalmente 4, 8, 16 o 32), el número de parámetros entrenables cae drásticamente, a menudo a **menos del 1%** del modelo original.

Durante el forward pass, la salida combina la ruta congelada y la ruta de bajo rango:

```text
h = W · x + (B · A) · x · (α / r)
```

El escalar `α` (alpha) es un factor de escala que controla con qué intensidad la actualización de LoRA influye en el modelo. Una heurística común es fijar `alpha` en el doble del rango.

### Por qué es tan eficiente

LoRA ofrece varias ventajas prácticas:

- **Huella entrenable diminuta**: solo las matrices `A` y `B` reciben gradientes, así que los estados del optimizador y los gradientes se reducen en la misma proporción.
- **Sin latencia de inferencia al fusionar**: después del entrenamiento, `B · A` se puede fusionar de nuevo en `W`, lo que produce un modelo estándar sin costo adicional en tiempo de inferencia.
- **Adaptadores portátiles**: los pesos entrenados ocupan apenas unos pocos megabytes. Puedes conservar un solo modelo base e intercambiar muchos adaptadores específicos por tarea sobre él.
- **Menor riesgo de olvido catastrófico**: como los pesos base permanecen congelados, el modelo conserva sus capacidades generales.

## Preparando el entorno

Para seguir los ejemplos prácticos, instala las bibliotecas principales del ecosistema de Hugging Face:

```bash
pip install transformers peft datasets accelerate
```

Para QLoRA (que veremos más adelante), también necesitarás `bitsandbytes`:

```bash
pip install bitsandbytes
```

> Nota: `bitsandbytes` requiere una GPU compatible con CUDA para sus kernels de 4 y 8 bits.

## Fine-tuning con LoRA: un ejemplo práctico

Recorramos un flujo de trabajo completo de fine-tuning. Cargaremos un modelo base, le agregaremos una configuración de LoRA, lo entrenaremos con un dataset y guardaremos el adaptador resultante.

### Cargando el modelo base y el tokenizador

```python
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

model_name = "mistralai/Mistral-7B-v0.1"

tokenizer = AutoTokenizer.from_pretrained(model_name)
tokenizer.pad_token = tokenizer.eos_token

model = AutoModelForCausalLM.from_pretrained(
    model_name,
    torch_dtype=torch.bfloat16,
    device_map="auto",
)
```

### Configurando LoRA

El objeto `LoraConfig` define el rango, el factor de escala, el dropout y qué módulos adaptar. Para LLMs de solo decodificador, las capas de proyección de atención (`q_proj`, `k_proj`, `v_proj`, `o_proj`) son los objetivos más comunes.

```python
from peft import LoraConfig, get_peft_model

lora_config = LoraConfig(
    r=16,                       # rango de las matrices de actualización
    lora_alpha=32,              # factor de escala (comúnmente 2 * r)
    target_modules=[
        "q_proj", "k_proj", "v_proj", "o_proj",
    ],
    lora_dropout=0.05,
    bias="none",
    task_type="CAUSAL_LM",
)

model = get_peft_model(model, lora_config)
model.print_trainable_parameters()
```

La llamada a `print_trainable_parameters()` revela la eficiencia de LoRA. Una salida típica se ve así:

```text
trainable params: 13,631,488 || all params: 7,255,453,696 || trainable%: 0.1879
```

Estamos entrenando menos del **0.2%** de los parámetros.

### Preparando el dataset

Para este ejemplo usamos un pequeño dataset de estilo instrucción. El paso clave es tokenizar cada ejemplo en un formato del que el modelo pueda aprender.

```python
from datasets import load_dataset

dataset = load_dataset("databricks/databricks-dolly-15k", split="train")

def format_example(example):
    prompt = (
        f"### Instruction:\n{example['instruction']}\n\n"
        f"### Response:\n{example['response']}"
    )
    return {"text": prompt}

dataset = dataset.map(format_example)

def tokenize(example):
    tokens = tokenizer(
        example["text"],
        truncation=True,
        max_length=512,
        padding="max_length",
    )
    tokens["labels"] = tokens["input_ids"].copy()
    return tokens

tokenized_dataset = dataset.map(tokenize, remove_columns=dataset.column_names)
```

### Entrenando el adaptador

Usamos el `Trainer` estándar de Hugging Face. Como solo los parámetros de LoRA son entrenables, este ciclo es mucho más ligero que el fine-tuning completo.

```python
from transformers import Trainer, TrainingArguments, DataCollatorForLanguageModeling

training_args = TrainingArguments(
    output_dir="./lora-mistral",
    per_device_train_batch_size=4,
    gradient_accumulation_steps=4,
    num_train_epochs=1,
    learning_rate=2e-4,
    bf16=True,
    logging_steps=10,
    save_strategy="epoch",
)

trainer = Trainer(
    model=model,
    args=training_args,
    train_dataset=tokenized_dataset,
    data_collator=DataCollatorForLanguageModeling(tokenizer, mlm=False),
)

trainer.train()
```

### Guardando y cargando el adaptador

Después del entrenamiento, guarda solo los pesos del adaptador. Normalmente ocupan apenas unos pocos megabytes.

```python
model.save_pretrained("./lora-mistral-adapter")
```

Para usar el adaptador más adelante, vuelve a cargar el modelo base y agrégale los pesos guardados:

```python
from peft import PeftModel

base_model = AutoModelForCausalLM.from_pretrained(
    model_name,
    torch_dtype=torch.bfloat16,
    device_map="auto",
)

model = PeftModel.from_pretrained(base_model, "./lora-mistral-adapter")
```

### Fusionando para inferencia

Si quieres un modelo independiente sin dependencia de PEFT en tiempo de inferencia, fusiona el adaptador con los pesos base:

```python
merged_model = model.merge_and_unload()
merged_model.save_pretrained("./mistral-merged")
```

El modelo fusionado se comporta exactamente como un modelo normal de Transformers, sin latencia adicional.

## QLoRA: fine-tuning en GPUs de consumo

LoRA ya reduce los parámetros entrenables, pero el **modelo base congelado** todavía ocupa una cantidad considerable de memoria. Un modelo de 7B en precisión de 16 bits necesita alrededor de 14 GB solo para cargarse, lo que puede superar la capacidad de las GPUs de consumo.

**QLoRA (Quantized LoRA)** resuelve esto cargando el modelo base congelado en **precisión de 4 bits** mientras mantiene los adaptadores de LoRA en mayor precisión para el entrenamiento. Esta combinación hace posible hacer fine-tuning de modelos que de otro modo no cabrían, llegando a veces a entrenar un modelo de 7B o incluso de 13B en una sola GPU de 16 GB.

QLoRA introduce tres técnicas clave:

- **4-bit NormalFloat (NF4)**: un tipo de dato de cuantización optimizado para los pesos con distribución normal de las redes neuronales.
- **Doble cuantización**: cuantizar las propias constantes de cuantización para ahorrar memoria adicional.
- **Optimizadores paginados**: usar la memoria unificada de NVIDIA para manejar los picos de memoria sin problemas.

### QLoRA en la práctica

El flujo de trabajo es casi idéntico al de LoRA estándar. La principal diferencia es el `BitsAndBytesConfig` que se usa al cargar el modelo, más un paso de preparación.

```python
import torch
from transformers import AutoModelForCausalLM, BitsAndBytesConfig
from peft import prepare_model_for_kbit_training, LoraConfig, get_peft_model

bnb_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_compute_dtype=torch.bfloat16,
    bnb_4bit_use_double_quant=True,
)

model = AutoModelForCausalLM.from_pretrained(
    "mistralai/Mistral-7B-v0.1",
    quantization_config=bnb_config,
    device_map="auto",
)

# Preparar el modelo cuantizado para el entrenamiento
model = prepare_model_for_kbit_training(model)

lora_config = LoraConfig(
    r=16,
    lora_alpha=32,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
    lora_dropout=0.05,
    bias="none",
    task_type="CAUSAL_LM",
)

model = get_peft_model(model, lora_config)
```

A partir de aquí, la configuración del `Trainer` y el ciclo de entrenamiento son exactamente iguales que en el ejemplo de LoRA. La única diferencia conceptual es que el modelo base vive en memoria de 4 bits mientras los gradientes fluyen solo a través de los adaptadores de LoRA de mayor precisión.

## Cómo elegir buenos hiperparámetros

Algunas pautas prácticas te ayudan a obtener buenos resultados:

- **Rango (`r`)**: empieza con 8 o 16. Los rangos más altos agregan capacidad, pero también más parámetros. Auméntalo solo si el modelo presenta underfitting.
- **Alpha (`lora_alpha`)**: un punto de partida común es `2 * r`. Escala la magnitud de la actualización de LoRA.
- **Módulos objetivo**: adaptar solo las proyecciones de atención es una buena opción por defecto. Para tareas más difíciles, también puedes apuntar a las capas MLP (`gate_proj`, `up_proj`, `down_proj`).
- **Tasa de aprendizaje**: LoRA tolera tasas de aprendizaje más altas que el fine-tuning completo. Valores entre `1e-4` y `3e-4` funcionan bien.
- **Dropout**: un `lora_dropout` pequeño (0.05-0.1) ayuda a regularizar cuando los datos son limitados.

## LoRA vs. fine-tuning completo

| Aspecto                 | Fine-tuning completo                  | LoRA / QLoRA                                   |
| ----------------------- | ------------------------------------- | ---------------------------------------------- |
| Parámetros entrenables  | 100%                                  | < 1%                                           |
| Memoria de GPU          | Muy alta                              | Baja a moderada                                |
| Almacenamiento por tarea| Copia completa del modelo             | Unos pocos MB por adaptador                    |
| Latencia de inferencia  | Base                                  | Base (después de fusionar)                     |
| Olvido catastrófico     | Mayor riesgo                          | Menor riesgo (la base permanece congelada)     |
| Ideal para              | Datasets grandes, cambios profundos   | La mayoría de las adaptaciones de tarea y dominio |

Para la gran mayoría de los casos de uso prácticos, LoRA y QLoRA ofrecen resultados comparables al fine-tuning completo a una fracción del costo.

## Conclusión

LoRA ha reducido de manera fundamental la barrera para personalizar Modelos de Lenguaje Grandes. Al aprovechar el bajo rango intrínseco de las actualizaciones de pesos, entrena una fracción diminuta de parámetros mientras mantiene congelado el poderoso modelo base. La biblioteca `peft` de Hugging Face hace que este enfoque sea fácil de adoptar, y **QLoRA** lo lleva aún más lejos al permitir el fine-tuning de modelos grandes en hardware de consumo mediante cuantización de 4 bits.

Ya sea que estés adaptando un modelo a un dominio de nicho, enseñándole un estilo de respuesta específico o construyendo varios adaptadores especializados sobre una base compartida, LoRA ofrece un camino eficiente, portátil y adecuado para producción. Con apenas unos pocos megabytes de pesos entrenados, puedes convertir un LLM de propósito general en un experto enfocado, sin tocar jamás los miles de millones de parámetros originales.
