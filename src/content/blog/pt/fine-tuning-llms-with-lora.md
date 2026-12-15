---
author: Obed Macallums
pubDatetime: 2026-06-28T10:00:00Z
title: "Fine-tuning de LLMs com LoRA: um guia prático"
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
description: "Um guia prático de fine-tuning de Large Language Models com LoRA (Low-Rank Adaptation). Entenda como funciona o fine-tuning eficiente em parâmetros, por que ele reduz drasticamente o uso de computação e memória, e como implementá-lo de ponta a ponta com Hugging Face PEFT e Transformers, incluindo QLoRA para GPUs de consumo."
translationOf: "fine-tuning-llms-with-lora"
sourceHash: "5e52ea7079265b4a99aa4bf5a741a4f8abfacb0a7e95596abf4827f8751729a9"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Fazer fine-tuning de um Large Language Model (LLM) costumava significar atualizar bilhões de parâmetros, um esforço que exigia clusters caros com várias GPUs e terabytes de memória. O **LoRA (Low-Rank Adaptation)** muda essa equação. Ao congelar o modelo original e treinar apenas um conjunto minúsculo de novos parâmetros, o LoRA torna possível especializar modelos enormes em uma única GPU. Neste guia, vamos ver como o LoRA funciona, por que ele é tão eficiente e como implementá-lo de ponta a ponta usando as bibliotecas `peft` e `transformers` da Hugging Face.

## Índice

## O que é fine-tuning?

LLMs pré-treinados como Llama, Mistral ou modelos no estilo GPT aprendem padrões gerais de linguagem a partir de corpora gigantescos. O **fine-tuning** adapta esse conhecimento geral a uma tarefa ou domínio específico, por exemplo, classificação de documentos jurídicos, respostas de suporte ao cliente ou geração de código em um estilo particular.

O **fine-tuning completo** tradicional atualiza todos os pesos do modelo. Para um modelo de 7 bilhões de parâmetros, isso significa:

- Armazenar os estados do otimizador (muitas vezes 2x o tamanho do modelo em memória).
- Manter gradientes para cada parâmetro.
- Produzir uma cópia completa do modelo para cada tarefa treinada.

Isso rapidamente se torna inviável. Um único modelo de 7B em precisão de 16 bits já precisa de cerca de 14 GB só para guardar os pesos, e o fine-tuning completo pode levar os requisitos de memória para além de 60-80 GB. Esse é o problema que os métodos de **fine-tuning eficiente em parâmetros (PEFT)** resolvem, e o LoRA é o mais popular entre eles.

## Como o LoRA funciona

O LoRA se baseia em uma observação simples, mas poderosa: as **atualizações de pesos** aprendidas durante o fine-tuning têm um **posto intrínseco** baixo. Em outras palavras, a mudança aplicada a uma matriz de pesos grande pode ser bem aproximada pelo produto de duas matrizes muito menores.

Considere uma matriz de pesos pré-treinada `W` com formato `(d, k)`. Em vez de atualizar `W` diretamente, o LoRA a congela e aprende uma atualização aditiva `ΔW`, expressa como uma decomposição de posto baixo:

```text
W_new = W + ΔW = W + (B · A)
```

Onde:

- `A` tem formato `(r, k)`
- `B` tem formato `(d, r)`
- `r` é o **posto** (rank), e `r << min(d, k)`

Apenas `A` e `B` são treinadas, enquanto `W` permanece congelada. Como `r` é pequeno (tipicamente 4, 8, 16 ou 32), o número de parâmetros treináveis cai drasticamente, muitas vezes para **menos de 1%** do modelo original.

Durante o forward pass, a saída combina o caminho congelado e o caminho de posto baixo:

```text
h = W · x + (B · A) · x · (α / r)
```

O escalar `α` (alpha) é um fator de escala que controla o quanto a atualização do LoRA influencia o modelo. Uma heurística comum é definir `alpha` como o dobro do rank.

### Por que isso é tão eficiente

O LoRA oferece várias vantagens práticas:

- **Pegada de treinamento minúscula**: apenas as matrizes `A` e `B` recebem gradientes, então os estados do otimizador e os gradientes encolhem na mesma proporção.
- **Sem latência de inferência após o merge**: depois do treinamento, `B · A` pode ser incorporado de volta em `W`, produzindo um modelo padrão sem nenhum custo extra na inferência.
- **Adapters portáteis**: os pesos treinados ocupam apenas alguns megabytes. Você pode manter um único modelo base e alternar entre vários adapters específicos de cada tarefa sobre ele.
- **Menor risco de esquecimento catastrófico**: como os pesos base continuam congelados, o modelo preserva suas capacidades gerais.

## Configurando o ambiente

Para acompanhar os exemplos práticos, instale as bibliotecas principais do ecossistema Hugging Face:

```bash
pip install transformers peft datasets accelerate
```

Para o QLoRA (abordado mais adiante), você também vai precisar do `bitsandbytes`:

```bash
pip install bitsandbytes
```

> Observação: o `bitsandbytes` requer uma GPU com suporte a CUDA para seus kernels de 4 e 8 bits.

## Fine-tuning com LoRA: um exemplo prático

Vamos percorrer um fluxo completo de fine-tuning. Vamos carregar um modelo base, anexar uma configuração LoRA, treiná-lo em um dataset e salvar o adapter resultante.

### Carregando o modelo base e o tokenizer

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

### Configurando o LoRA

O objeto `LoraConfig` define o rank, o fator de escala, o dropout e quais módulos adaptar. Para LLMs somente decoder, as camadas de projeção da atenção (`q_proj`, `k_proj`, `v_proj`, `o_proj`) são os alvos mais comuns.

```python
from peft import LoraConfig, get_peft_model

lora_config = LoraConfig(
    r=16,                       # rank das matrizes de atualização
    lora_alpha=32,              # fator de escala (geralmente 2 * r)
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

A chamada `print_trainable_parameters()` revela a eficiência do LoRA. Uma saída típica é assim:

```text
trainable params: 13,631,488 || all params: 7,255,453,696 || trainable%: 0.1879
```

Estamos treinando menos de **0,2%** dos parâmetros.

### Preparando o dataset

Neste exemplo, usamos um pequeno dataset no estilo de instruções. O passo principal é tokenizar cada exemplo em um formato com o qual o modelo consiga aprender.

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

### Treinando o adapter

Usamos o `Trainer` padrão da Hugging Face. Como apenas os parâmetros do LoRA são treináveis, esse loop é muito mais leve do que o fine-tuning completo.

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

### Salvando e carregando o adapter

Depois do treinamento, salve apenas os pesos do adapter. Normalmente eles ocupam só alguns megabytes.

```python
model.save_pretrained("./lora-mistral-adapter")
```

Para usar o adapter depois, carregue novamente o modelo base e anexe os pesos salvos:

```python
from peft import PeftModel

base_model = AutoModelForCausalLM.from_pretrained(
    model_name,
    torch_dtype=torch.bfloat16,
    device_map="auto",
)

model = PeftModel.from_pretrained(base_model, "./lora-mistral-adapter")
```

### Fazendo o merge para inferência

Se você quer um modelo independente, sem depender do PEFT na inferência, faça o merge do adapter nos pesos base:

```python
merged_model = model.merge_and_unload()
merged_model.save_pretrained("./mistral-merged")
```

O modelo resultante se comporta exatamente como um modelo normal do Transformers, sem latência adicional.

## QLoRA: fine-tuning em GPUs de consumo

O LoRA já reduz os parâmetros treináveis, mas o **modelo base congelado** ainda ocupa bastante memória. Um modelo de 7B em precisão de 16 bits precisa de cerca de 14 GB só para ser carregado, o que pode exceder a capacidade de GPUs de consumo.

O **QLoRA (Quantized LoRA)** resolve isso carregando o modelo base congelado em **precisão de 4 bits**, enquanto mantém os adapters LoRA em precisão maior para o treinamento. Essa combinação permite fazer fine-tuning de modelos que, de outra forma, não caberiam na memória, às vezes treinando um modelo de 7B ou até 13B em uma única GPU de 16 GB.

O QLoRA introduz três técnicas principais:

- **4-bit NormalFloat (NF4)**: um tipo de dado de quantização otimizado para os pesos normalmente distribuídos das redes neurais.
- **Quantização dupla**: quantiza as próprias constantes de quantização para economizar ainda mais memória.
- **Otimizadores paginados**: usam a memória unificada da NVIDIA para lidar com picos de memória de forma suave.

### QLoRA na prática

O fluxo é quase idêntico ao do LoRA padrão. A principal diferença é o `BitsAndBytesConfig` usado ao carregar o modelo, mais uma etapa de preparação.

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

# Prepara o modelo quantizado para o treinamento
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

A partir daqui, a configuração do `Trainer` e o loop de treinamento são exatamente os mesmos do exemplo com LoRA. A única diferença conceitual é que o modelo base fica em memória de 4 bits, enquanto os gradientes fluem apenas pelos adapters LoRA de maior precisão.

## Escolhendo bons hiperparâmetros

Algumas diretrizes práticas ajudam a obter bons resultados:

- **Rank (`r`)**: comece com 8 ou 16. Ranks maiores adicionam capacidade, mas também mais parâmetros. Aumente apenas se o modelo apresentar underfitting.
- **Alpha (`lora_alpha`)**: um ponto de partida comum é `2 * r`. Ele escala a magnitude da atualização do LoRA.
- **Módulos-alvo**: adaptar apenas as projeções da atenção é um bom padrão. Para tarefas mais difíceis, você também pode incluir as camadas MLP (`gate_proj`, `up_proj`, `down_proj`).
- **Taxa de aprendizado**: o LoRA tolera taxas de aprendizado maiores do que o fine-tuning completo. Valores entre `1e-4` e `3e-4` funcionam bem.
- **Dropout**: um `lora_dropout` pequeno (0,05-0,1) ajuda na regularização quando há poucos dados.

## LoRA vs. fine-tuning completo

| Aspecto                    | Fine-tuning completo                    | LoRA / QLoRA                                  |
| -------------------------- | --------------------------------------- | --------------------------------------------- |
| Parâmetros treináveis      | 100%                                    | < 1%                                          |
| Memória de GPU             | Muito alta                              | Baixa a moderada                              |
| Armazenamento por tarefa   | Cópia completa do modelo                | Alguns MB por adapter                         |
| Latência de inferência     | Baseline                                | Baseline (após o merge)                       |
| Esquecimento catastrófico  | Risco maior                             | Risco menor (a base continua congelada)       |
| Ideal para                 | Datasets grandes, mudanças profundas    | A maioria das adaptações de tarefa e domínio  |

Na grande maioria dos casos de uso práticos, LoRA e QLoRA entregam resultados comparáveis ao fine-tuning completo por uma fração do custo.

## Conclusão

O LoRA reduziu fundamentalmente a barreira para personalizar Large Language Models. Ao explorar o baixo posto intrínseco das atualizações de pesos, ele treina uma fração minúscula dos parâmetros enquanto mantém congelado o poderoso modelo base. A biblioteca `peft` da Hugging Face torna essa abordagem simples de adotar, e o **QLoRA** vai ainda mais longe ao permitir o fine-tuning de modelos grandes em hardware de consumo por meio da quantização de 4 bits.

Seja para adaptar um modelo a um domínio de nicho, ensinar a ele um estilo de resposta específico ou construir vários adapters especializados sobre uma base compartilhada, o LoRA oferece um caminho eficiente, portátil e pronto para produção. Com apenas alguns megabytes de pesos treinados, você pode transformar um LLM de uso geral em um especialista focado, sem nunca tocar nos bilhões de parâmetros originais.
