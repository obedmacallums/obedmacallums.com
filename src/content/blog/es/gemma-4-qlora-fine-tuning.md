---
author: Obed Macallums
pubDatetime: 2026-12-15T16:25:54Z
title: "Fine-tuning de Gemma 4 con QLoRA en una sola GPU"
featured: false
draft: false
tags:
  - llm
  - lora
  - qlora
  - fine-tuning
  - huggingface
  - gemma
description: "Hagan fine-tuning de los modelos Gemma 4 de Google, con licencia Apache 2.0, usando QLoRA de 4 bits con Transformers, PEFT y TRL. Aprendan a dar formato a un dataset prompt-completion para que la pérdida cubra solo la respuesta, a entrenar con SFTTrainer, a medir la mejora frente al modelo base y a fusionar el adaptador en un checkpoint independiente."
translationOf: "gemma-4-qlora-fine-tuning"
sourceHash: "d6e405aeba32feed8d38a9c2466fbf5fb323a6c23923c0336f618d0a271d4593"
translatedAt: "2026-12-15T18:05:48.142Z"
---

Google lanzó **Gemma 4** en 2026 bajo la licencia **Apache 2.0**, así que pueden hacerle fine-tuning, distribuirlo y vender productos construidos sobre él sin una política de uso personalizada. Los checkpoints más pequeños también son lo bastante chicos como para hacerles fine-tuning con **QLoRA** en una sola GPU de consumo o en la nube. En este tutorial tomamos el modelo ajustado por instrucciones `google/gemma-4-E2B-it`, le enseñamos a convertir preguntas en lenguaje natural en SQL y recorremos el flujo de trabajo completo: el formato del dataset, la pérdida solo sobre la completion, el entrenamiento en 4 bits con el `SFTTrainer` de TRL, una evaluación de antes y después y la fusión del adaptador.

Si LoRA y QLoRA son nuevos para ustedes, lean primero [Fine-tuning de LLMs con LoRA: una guía práctica](/posts/fine-tuning-llms-with-lora/). Ese artículo explica las matemáticas de bajo rango y el tipo de dato NF4. Aquí nos enfocamos en lo que es específico de Gemma 4 y del stack actual de Hugging Face.

## Tabla de contenidos

## La familia Gemma 4

Gemma 4 viene en cinco tamaños, cada uno con un checkpoint preentrenado y otro ajustado por instrucciones (`-it`) en el Hugging Face Hub:

| Modelo        | Id en el Hub (ajustado por instrucciones) | Contexto | Modalidades          |
| ------------- | -------------------------- | ------- | ------------------- |
| E2B           | `google/gemma-4-E2B-it`    | 128K    | Texto, imagen, audio  |
| E4B           | `google/gemma-4-E4B-it`    | 128K    | Texto, imagen, audio  |
| 12B Unified   | `google/gemma-4-12B-it`    | 256K    | Texto, imagen, audio  |
| 26B A4B (MoE) | `google/gemma-4-26B-A4B-it` | 256K   | Texto, imagen         |
| 31B (Dense)   | `google/gemma-4-31B-it`    | 256K    | Texto, imagen         |

Algunos puntos importan para el fine-tuning:

- **Los modelos "E" son multimodales.** Incluso E2B incluye una torre de visión y una torre de audio junto al modelo de lenguaje. Para una tarea solo de texto queremos LoRA únicamente en el modelo de lenguaje, así que excluimos esas torres de forma explícita.
- **Se cargan como `Gemma4ForConditionalGeneration`.** En Transformers, el tipo de modelo `gemma4` se asigna a `Gemma4ForConditionalGeneration` tanto para `AutoModelForCausalLM` como para `AutoModelForMultimodalLM`, así que los mismos pesos funcionan con cualquiera de las dos clases auto.
- **El modelo 26B A4B es un Mixture-of-Experts.** Sus expertos se almacenan como parámetros fusionados en lugar de capas `nn.Linear` separadas, así que LoRA con un simple `target_modules` se comporta de otra manera ahí. Empiecen con E2B o E4B y luego pasen al modelo denso de 31B si tienen la memoria.

Usamos **E2B** en todo el tutorial porque cabe holgadamente en 4 bits en una GPU de 16 GB. Cambiar a E4B es un cambio de una sola línea.

## Configuración del entorno

Gemma 4 necesita una versión reciente de Transformers 5.x. La guía oficial de QLoRA para Gemma pide `transformers>=5.10.1` y `peft>=0.19.0`. Este artículo se verificó contra el código fuente de TRL 1.20, que es donde `SFTTrainer` acepta directamente un argumento `quantization_config`:

```bash
pip install -U "transformers>=5.10.1" "trl>=1.20.0" "peft>=0.19.0" accelerate datasets bitsandbytes
```

Necesitan una GPU CUDA con soporte para **bfloat16** (Ampere o más reciente, por ejemplo una RTX 3090/4090, A10G, L4 o A100), porque los kernels de 4 bits de `bitsandbytes` corren en CUDA y calculamos en bfloat16.

Gemma 4 tiene licencia Apache 2.0, así que solo necesitan iniciar sesión en el Hub si quieren subir su adaptador:

```bash
hf auth login
```

## Preparación de un dataset de texto a SQL

Usamos `philschmid/gretel-synthetic-text-to-sql`, un dataset sintético en el que cada fila tiene un esquema de base de datos (`sql_context`), una pregunta (`sql_prompt`) y la consulta de referencia (`sql`). Es un buen objetivo para fine-tuning porque la salida esperada es corta, estructurada y fácil de puntuar automáticamente.

### El formato prompt-completion

El `SFTTrainer` de TRL entiende varios formatos de dataset. El que queremos es **prompt-completion conversacional**: cada ejemplo tiene un `prompt` (una lista de mensajes) y una `completion` (el mensaje del asistente que queremos que el modelo aprenda).

Este formato importa para la pérdida. En `SFTConfig`, `completion_only_loss` tiene `None` como valor predeterminado, lo que significa: *si el dataset tiene columnas `prompt` y `completion`, calcular la pérdida solo sobre los tokens de la completion*. El trainer tokeniza el prompt solo con `add_generation_prompt=True`, tokeniza prompt + completion y construye una `completion_mask` que pone en cero la parte del prompt. El modelo nunca se penaliza por "predecir" el esquema o la pregunta, solo por el SQL que escribe.

La alternativa, `assistant_only_loss=True` sobre un dataset de `messages`, depende de los marcadores `{% generation %}` en la plantilla de chat. La plantilla de Gemma 4 no los incluye, así que TRL tiene que sustituirla por una plantilla de entrenamiento parcheada tras bambalinas. Prompt-completion funciona con la propia plantilla del modelo, lo que la convierte aquí en la opción más simple y transparente.

```python
from datasets import load_dataset

SYSTEM_MESSAGE = (
    "You are a text-to-SQL assistant. Given a database schema and a question, "
    "answer with a single SQL query and nothing else."
)


def create_conversation(sample):
    user_message = f"Schema:\n{sample['sql_context']}\n\nQuestion:\n{sample['sql_prompt']}"
    return {
        "prompt": [
            {"role": "system", "content": SYSTEM_MESSAGE},
            {"role": "user", "content": user_message},
        ],
        "completion": [
            {"role": "assistant", "content": sample["sql"]},
        ],
    }


raw = load_dataset("philschmid/gretel-synthetic-text-to-sql", split="train")
raw = raw.shuffle(seed=42).select(range(10_500))

dataset = raw.map(create_conversation, remove_columns=raw.column_names)
dataset = dataset.train_test_split(test_size=500, seed=42)

print(dataset)
print(dataset["train"][0]["prompt"][1]["content"][:300])
print(dataset["train"][0]["completion"][0]["content"])
```

Diez mil ejemplos de entrenamiento son más que suficientes para una tarea tan acotada. Una época tarda bastante menos de una hora en una sola GPU moderna con la configuración de abajo. Los 500 ejemplos reservados sirven tanto como conjunto de evaluación del trainer como para nuestra evaluación de coincidencia exacta.

La plantilla de chat de Gemma 4 admite un rol `system` y lo renderiza en su propio bloque `<|turn>system`. El modo de razonamiento está **desactivado** por defecto (`enable_thinking` tiene `false` como valor predeterminado en la plantilla), que es lo que queremos para una salida corta y determinista como SQL.

## Carga del tokenizador y de la configuración de cuantización

Gemma 4 incluye un `AutoProcessor` que agrupa el tokenizador con los procesadores de imagen y audio. Para una tarea solo de texto únicamente necesitamos su tokenizador:

```python
import torch
from transformers import AutoProcessor, BitsAndBytesConfig

model_id = "google/gemma-4-E2B-it"

processor = AutoProcessor.from_pretrained(model_id)
tokenizer = processor.tokenizer

quantization_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,
    bnb_4bit_compute_dtype=torch.bfloat16,
    bnb_4bit_quant_storage=torch.bfloat16,
)
```

Las primeras cuatro opciones son QLoRA clásico: pesos NF4, doble cuantización de las escalas y bfloat16 para las multiplicaciones de matrices reales. `bnb_4bit_quant_storage=torch.bfloat16` define el dtype del tensor que contiene los pesos empaquetados de 4 bits. Su valor predeterminado es `torch.uint8`. Ponerlo en bfloat16 hace que las capas cuantizadas se vean como el resto del modelo, lo que ayuda cuando más adelante distribuyen el entrenamiento con FSDP. En una sola GPU no causa ningún problema.

## Configuración de LoRA para Gemma 4

Las capas del decodificador del modelo de lenguaje usan los nombres de proyección conocidos: `q_proj`, `k_proj`, `v_proj`, `o_proj` en la atención y `gate_proj`, `up_proj`, `down_proj` en el MLP. El detalle es que las **torres de visión y audio usan los mismos nombres**, así que una lista simple de `target_modules` también las abarcaría. Ahí esas proyecciones están envueltas en módulos `Gemma4ClippableLinear`, que LoRA no puede adaptar, así que `get_peft_model` lanzaría un error. `exclude_modules` acepta una expresión regular y las filtra:

```python
from peft import LoraConfig

peft_config = LoraConfig(
    r=16,
    lora_alpha=32,
    lora_dropout=0.05,
    bias="none",
    target_modules=[
        "q_proj", "k_proj", "v_proj", "o_proj",
        "gate_proj", "up_proj", "down_proj",
    ],
    exclude_modules=r"model\.(vision_tower|audio_tower)\..*",
    task_type="CAUSAL_LM",
)
```

Apuntar a las siete proyecciones en lugar de solo a la atención le da al adaptador más capacidad a cambio de un aumento modesto de parámetros. Es la opción predeterminada en la propia guía de QLoRA para Gemma 4 de Google y suele entrenar más rápido en tareas de salida estructurada como SQL.

## Medición de la línea base

Antes de entrenar nada, midan qué tan bien lo hace el modelo base. De lo contrario, no pueden saber si el fine-tuning ayudó. Usamos **coincidencia exacta normalizada**: quitar los bloques de código Markdown, colapsar los espacios en blanco, eliminar un punto y coma final y comparar sin distinguir mayúsculas de minúsculas. Es una métrica estricta, ya que dos consultas distintas pueden ser igual de correctas, pero es barata y se mueve claramente cuando el modelo aprende el estilo del dataset.

```python
import re


def normalize_sql(text):
    text = re.sub(r"```(?:sql)?", "", text, flags=re.IGNORECASE)
    text = " ".join(text.split()).strip().rstrip(";").strip()
    return text.lower()


@torch.no_grad()
def generate_sql(model, tok, sample, max_new_tokens=256):
    prompt = tok.apply_chat_template(
        sample["prompt"], tokenize=False, add_generation_prompt=True
    )
    # The chat template already adds <bos>, so don't add special tokens twice
    inputs = tok(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
    input_len = inputs["input_ids"].shape[-1]
    outputs = model.generate(**inputs, max_new_tokens=max_new_tokens, do_sample=False)
    return tok.decode(outputs[0][input_len:], skip_special_tokens=True).strip()


def evaluate(model, tok, samples, limit=100):
    hits = 0
    subset = samples.select(range(limit))
    for sample in subset:
        predicted = generate_sql(model, tok, sample)
        expected = sample["completion"][0]["content"]
        hits += normalize_sql(predicted) == normalize_sql(expected)
    return hits / limit
```

Ahora carguen el modelo base en 4 bits y puntúenlo con los primeros 100 ejemplos reservados:

```python
from transformers import AutoModelForCausalLM

base_model = AutoModelForCausalLM.from_pretrained(
    model_id,
    quantization_config=quantization_config,
    dtype=torch.bfloat16,
    device_map="auto",
)
base_model.eval()

sample = dataset["test"][0]
print("Prediction:", generate_sql(base_model, tokenizer, sample))
print("Reference: ", sample["completion"][0]["content"])

baseline_score = evaluate(base_model, tokenizer, dataset["test"])
print(f"Baseline exact match: {baseline_score:.1%}")

# Free the GPU before training
del base_model
torch.cuda.empty_cache()
```

Esperen una puntuación baja. Los modelos ajustados por instrucciones suelen escribir buen SQL que aun así no coincide exactamente con la referencia: lo envuelven en explicaciones, eligen alias distintos o lo formatean en varias líneas. El fine-tuning le enseña al modelo el contrato de salida que realmente quieren.

## Entrenamiento con SFTTrainer

TRL puede cargar el modelo por ustedes. Pasen el id del modelo como cadena junto con `quantization_config` y `peft_config`, y `SFTTrainer` carga el checkpoint en 4 bits, lo envuelve con el adaptador LoRA y prepara el dataset.

```python
from trl import SFTConfig, SFTTrainer

training_args = SFTConfig(
    output_dir="gemma-4-e2b-text-to-sql",
    max_length=1024,
    num_train_epochs=1,
    per_device_train_batch_size=4,
    per_device_eval_batch_size=4,
    gradient_accumulation_steps=4,
    optim="paged_adamw_8bit",
    learning_rate=2e-4,
    lr_scheduler_type="cosine",
    warmup_steps=0.05,
    weight_decay=0.01,
    max_grad_norm=1.0,
    bf16=True,
    logging_steps=10,
    eval_strategy="epoch",
    save_strategy="epoch",
    model_init_kwargs={"dtype": torch.bfloat16},
    report_to="none",
)

trainer = SFTTrainer(
    model=model_id,
    args=training_args,
    train_dataset=dataset["train"],
    eval_dataset=dataset["test"],
    processing_class=tokenizer,
    quantization_config=quantization_config,
    peft_config=peft_config,
)

trainer.model.print_trainable_parameters()
trainer.train()
trainer.save_model()
```

Algunas de estas opciones son fáciles de configurar mal:

- **`model_init_kwargs={"dtype": torch.bfloat16}`**: cuando `SFTTrainer` carga un modelo a partir de una cadena, usa **float32** por defecto a menos que le pasen un `dtype`. Eso difiere del `from_pretrained` simple en Transformers 5, que infiere el dtype a partir de la configuración. Sin esta línea, las partes no cuantizadas del modelo (normalizaciones, embeddings, la cabeza de salida) quedarían en float32 y usarían mucha más memoria. De todos modos, TRL convierte los propios pesos de LoRA a bfloat16 cuando entrenan un modelo cuantizado con `bf16=True`.
- **`processing_class=tokenizer`**: pasar el tokenizador en lugar del procesador completo le indica a TRL que se trata de una ejecución solo de texto. Si lo omiten, TRL carga un `AutoProcessor` para los modelos multimodales.
- **`max_length=1024`**: las secuencias más largas que esto se truncan, conservando el inicio (`truncation_mode="keep_start"`). Los esquemas de este dataset son cortos, así que 1024 tokens dejan espacio de sobra. Auméntenlo para contextos más largos.
- **Gradient checkpointing** ya está **activado** por defecto en `SFTConfig` (a diferencia de `TrainingArguments`), lo que explica en buena parte por qué esto cabe en una GPU pequeña.
- **`warmup_steps=0.05`**: en Transformers 5, un float en `[0, 1)` es una proporción del total de pasos, así que esto significa un warmup del 5%.
- **`optim="paged_adamw_8bit"`** mantiene los estados del optimizador en 8 bits y los pagina a la memoria de la CPU durante los picos, uno de los trucos originales de QLoRA.

El tamaño de batch efectivo es `4 × 4 = 16`, así que una época sobre 10,000 ejemplos equivale a unos 625 pasos del optimizador. Con `eval_strategy="epoch"`, el trainer reporta `eval_loss` sobre los 500 ejemplos reservados al final. `trainer.save_model()` escribe solo el adaptador (`adapter_model.safetensors` y `adapter_config.json`) en `output_dir`, normalmente unas cuantas decenas de megabytes.

Si se quedan sin memoria, bajen `per_device_train_batch_size` a 2 y suban `gradient_accumulation_steps` a 8. El tamaño de batch efectivo se mantiene igual.

## Fusión del adaptador

Podrían servir el modelo base con el adaptador acoplado, pero fusionarlo les da un checkpoint estándar que cualquier runtime compatible con Transformers puede cargar. **No fusionen en el modelo de 4 bits.** Incorporar `B · A` en pesos cuantizados agrega error de redondeo. Vuelvan a cargar el modelo base en bfloat16 y fusionen ahí:

```python
import gc

from peft import PeftModel

# The trainer holds reference cycles, so collect them before releasing GPU memory
del trainer
gc.collect()
torch.cuda.empty_cache()

base_bf16 = AutoModelForCausalLM.from_pretrained(
    model_id,
    dtype=torch.bfloat16,
    device_map="auto",
)
peft_model = PeftModel.from_pretrained(base_bf16, training_args.output_dir)
merged_model = peft_model.merge_and_unload()

merged_dir = "gemma-4-e2b-text-to-sql-merged"
merged_model.save_pretrained(merged_dir)
processor.save_pretrained(merged_dir)
```

Guardar el **procesador**, y no solo el tokenizador, mantiene las configuraciones de preprocesamiento de imagen y audio junto a los pesos. El checkpoint fusionado sigue siendo un modelo Gemma 4 multimodal completo. Solo cambiamos los pesos de su modelo de lenguaje.

## Evaluación del modelo con fine-tuning

Ejecuten la misma evaluación sobre el modelo fusionado para que la comparación sea justa:

```python
merged_model.eval()

sample = dataset["test"][0]
print("Prediction:", generate_sql(merged_model, tokenizer, sample))
print("Reference: ", sample["completion"][0]["content"])

finetuned_score = evaluate(merged_model, tokenizer, dataset["test"])
print(f"Baseline exact match:   {baseline_score:.1%}")
print(f"Fine-tuned exact match: {finetuned_score:.1%}")
```

Tengan en cuenta que la línea base se ejecutó en 4 bits mientras que el modelo fusionado se ejecuta en bfloat16, así que parte de cualquier diferencia puede deberse a la precisión. Para una comparación estricta, carguen también el modelo base en bfloat16 para la línea base, si cabe en memoria.

Los números exactos dependen de su hardware, la semilla y los hiperparámetros, así que ejecuten la evaluación ustedes mismos en lugar de confiar en una cifra de un artículo de blog. Lo que deberían ver cualitativamente: el modelo con fine-tuning deja de agregar texto explicativo y bloques de código y responde con una sola consulta en el estilo del dataset de referencia. Eso por sí solo mueve mucho la coincidencia exacta. Para una métrica más permisiva, ejecuten ambas consultas sobre el esquema de `sql_context` en SQLite y comparen los conjuntos de resultados.

Para usar el modelo fusionado más adelante, cárguenlo como cualquier otro checkpoint:

```python
reloaded = AutoModelForCausalLM.from_pretrained(merged_dir, dtype=torch.bfloat16, device_map="auto")
reloaded_tokenizer = AutoProcessor.from_pretrained(merged_dir).tokenizer

question = {
    "prompt": [
        {"role": "system", "content": SYSTEM_MESSAGE},
        {
            "role": "user",
            "content": (
                "Schema:\nCREATE TABLE trees (id INT, species TEXT, height_m REAL);\n\n"
                "Question:\nWhat is the average height per species?"
            ),
        },
    ]
}
print(generate_sql(reloaded, reloaded_tokenizer, question))
```

## Consejos prácticos

- **Escalar**: cambiar `model_id` a `google/gemma-4-E4B-it` no requiere ningún otro cambio. Para el modelo denso de 31B, QLoRA sigue aplicando, pero necesitan una GPU de 40-80 GB. Bajen el tamaño de batch y mantengan activado el gradient checkpointing.
- **Rango**: `r=16` es un buen valor predeterminado. Si la pérdida de evaluación se estanca pronto y las salidas siguen sin respetar el formato, prueben `r=32` con `lora_alpha=64`.
- **Sobreajuste**: en datasets acotados, vigilen `eval_loss`. Si empieza a subir mientras la pérdida de entrenamiento sigue bajando, usen menos pasos o una tasa de aprendizaje más pequeña (`1e-4`).
- **Modo de razonamiento**: si su tarea se beneficia del razonamiento, agreguen `"chat_template_kwargs": {"enable_thinking": True}` a cada ejemplo. TRL lo reenvía a `apply_chat_template`. Luego pongan el razonamiento en el campo `reasoning_content` del mensaje del asistente, como hace la guía oficial de Google con un dataset de razonamiento multilingüe.
- **Subir al Hub**: configuren `push_to_hub=True` en `SFTConfig` para subir solo el adaptador, o llamen a `merged_model.push_to_hub(...)` para los pesos fusionados.

## Conclusión

Gemma 4 combina una licencia Apache 2.0 permisiva con checkpoints lo bastante pequeños como para hacerles fine-tuning en una sola GPU. Con el stack actual de Hugging Face, todo el flujo de trabajo de QLoRA cabe en un puñado de llamadas. `BitsAndBytesConfig` carga los pesos en 4 bits. `LoraConfig` con `exclude_modules` mantiene el adaptador en el modelo de lenguaje. El `SFTTrainer` de TRL recibe directamente el id del modelo, la configuración de cuantización y la configuración de PEFT. Un dataset prompt-completion les da pérdida solo sobre la completion sin ningún collator personalizado.

Los detalles que más importan son fáciles de pasar por alto: pasar un `dtype` bfloat16 a través de `model_init_kwargs`, excluir las torres de visión y audio, medir una línea base antes de entrenar y fusionar en una copia de 16 bits del modelo base en lugar de la cuantizada. Con eso resuelto, la misma receta funciona para cualquier tarea acotada en la que ustedes controlen el formato de salida, como SQL, extracción de JSON, etiquetas de clasificación o respuestas de un dominio específico.

## Referencias

- [Ficha del modelo Gemma 4](https://ai.google.dev/gemma/docs/core/model_card_4)
- [Fine-tuning de Gemma con Hugging Face Transformers y QLoRA (guía oficial)](https://ai.google.dev/gemma/docs/core/huggingface_text_finetune_qlora)
- [Modelos Gemma 4 en el Hugging Face Hub](https://huggingface.co/collections/google/gemma-4)
- [Documentación de `SFTTrainer` de TRL](https://huggingface.co/docs/trl/sft_trainer)
- [Documentación de LoRA en PEFT](https://huggingface.co/docs/peft/package_reference/lora)
- [Cuantización con bitsandbytes en Transformers](https://huggingface.co/docs/transformers/quantization/bitsandbytes)
- [Código fuente de TRL](https://github.com/huggingface/trl)
- [Dataset sintético de texto a SQL de Gretel](https://huggingface.co/datasets/philschmid/gretel-synthetic-text-to-sql)
