---
author: Obed Macallums
pubDatetime: 2026-12-15T16:25:54Z
title: "Fine-tuning do Gemma 4 com QLoRA em uma única GPU"
featured: false
draft: false
tags:
  - llm
  - lora
  - qlora
  - fine-tuning
  - huggingface
  - gemma
description: "Faça o fine-tuning dos modelos Gemma 4 do Google, com licença Apache 2.0, usando QLoRA em 4 bits com Transformers, PEFT e TRL. Aprenda a formatar um dataset prompt-completion para que a loss cubra apenas a resposta, a treinar com o SFTTrainer, a medir a melhoria em relação ao modelo base e a mesclar o adapter em um checkpoint independente."
translationOf: "gemma-4-qlora-fine-tuning"
sourceHash: "d6e405aeba32feed8d38a9c2466fbf5fb323a6c23923c0336f618d0a271d4593"
translatedAt: "2026-12-15T18:05:48.142Z"
---

O Google lançou o **Gemma 4** em 2026 sob a licença **Apache 2.0**, então você pode fazer fine-tuning dele, distribuí-lo e vender produtos construídos sobre ele sem uma política de uso personalizada. Os checkpoints menores também são pequenos o bastante para fazer fine-tuning com **QLoRA** em uma única GPU doméstica ou na nuvem. Neste tutorial, pegamos o modelo instruction-tuned `google/gemma-4-E2B-it`, ensinamos ele a transformar perguntas em linguagem natural em SQL e percorremos o fluxo completo: formatação do dataset, loss apenas na completion, treinamento em 4 bits com o `SFTTrainer` do TRL, uma avaliação de antes e depois e a mesclagem do adapter.

Se LoRA e QLoRA são novidade para você, leia primeiro [Fine-tuning LLMs with LoRA: A Practical Guide](/posts/fine-tuning-llms-with-lora/). Esse post explica a matemática de baixo posto e o tipo de dado NF4. Aqui focamos no que é específico do Gemma 4 e do stack atual da Hugging Face.

## Índice

## A família Gemma 4

O Gemma 4 vem em cinco tamanhos, cada um com um checkpoint pré-treinado e um instruction-tuned (`-it`) no Hugging Face Hub:

| Modelo        | Id no Hub (instruction-tuned) | Contexto | Modalidades          |
| ------------- | -------------------------- | ------- | ------------------- |
| E2B           | `google/gemma-4-E2B-it`    | 128K    | Texto, imagem, áudio  |
| E4B           | `google/gemma-4-E4B-it`    | 128K    | Texto, imagem, áudio  |
| 12B Unified   | `google/gemma-4-12B-it`    | 256K    | Texto, imagem, áudio  |
| 26B A4B (MoE) | `google/gemma-4-26B-A4B-it` | 256K   | Texto, imagem         |
| 31B (Dense)   | `google/gemma-4-31B-it`    | 256K    | Texto, imagem         |

Alguns pontos importam para o fine-tuning:

- **Os modelos "E" são multimodais.** Até o E2B vem com uma vision tower e uma audio tower ao lado do modelo de linguagem. Para uma tarefa só de texto, queremos LoRA apenas no modelo de linguagem, então excluímos essas towers explicitamente.
- **Eles carregam como `Gemma4ForConditionalGeneration`.** No Transformers, o tipo de modelo `gemma4` é mapeado para `Gemma4ForConditionalGeneration` tanto em `AutoModelForCausalLM` quanto em `AutoModelForMultimodalLM`, então os mesmos pesos funcionam com qualquer uma das duas auto classes.
- **O modelo 26B A4B é um Mixture-of-Experts.** Seus experts são armazenados como parâmetros fundidos em vez de camadas `nn.Linear` separadas, então o LoRA simples com `target_modules` se comporta de forma diferente ali. Comece com o E2B ou o E4B e depois suba para o modelo denso 31B se você tiver memória.

Usamos o **E2B** ao longo de todo o post porque ele cabe com folga em 4 bits em uma GPU de 16 GB. Trocar para o E4B é uma mudança de uma linha.

## Configurando o ambiente

O Gemma 4 precisa de uma versão recente do Transformers 5.x. O guia oficial de QLoRA do Gemma pede `transformers>=5.10.1` e `peft>=0.19.0`. Este post foi verificado contra o código-fonte do TRL 1.20, versão em que o `SFTTrainer` aceita um argumento `quantization_config` diretamente:

```bash
pip install -U "transformers>=5.10.1" "trl>=1.20.0" "peft>=0.19.0" accelerate datasets bitsandbytes
```

Você precisa de uma GPU CUDA com suporte a **bfloat16** (Ampere ou mais recente, por exemplo uma RTX 3090/4090, A10G, L4 ou A100), porque os kernels de 4 bits do `bitsandbytes` rodam em CUDA e fazemos os cálculos em bfloat16.

O Gemma 4 tem licença Apache 2.0, então você só precisa fazer login no Hub se quiser enviar o seu adapter:

```bash
hf auth login
```

## Preparando um dataset de text-to-SQL

Usamos o `philschmid/gretel-synthetic-text-to-sql`, um dataset sintético em que cada linha tem um schema de banco de dados (`sql_context`), uma pergunta (`sql_prompt`) e a query de referência (`sql`). É um bom alvo de fine-tuning porque a saída esperada é curta, estruturada e fácil de pontuar automaticamente.

### O formato prompt-completion

O `SFTTrainer` do TRL entende vários formatos de dataset. O que queremos é o **prompt-completion conversacional**: cada exemplo tem um `prompt` (uma lista de mensagens) e uma `completion` (a mensagem do assistente que queremos que o modelo aprenda).

Esse formato importa para a loss. No `SFTConfig`, `completion_only_loss` tem como padrão `None`, o que significa: *se o dataset tiver as colunas `prompt` e `completion`, calcule a loss apenas nos tokens da completion*. O trainer tokeniza o prompt sozinho com `add_generation_prompt=True`, tokeniza prompt + completion e monta uma `completion_mask` que zera a parte do prompt. O modelo nunca é penalizado por "prever" o schema ou a pergunta, apenas pelo SQL que escreve.

A alternativa, `assistant_only_loss=True` em um dataset de `messages`, depende de marcadores `{% generation %}` no chat template. O template do Gemma 4 não os inclui, então o TRL precisa trocar por um template de treinamento modificado nos bastidores. O prompt-completion funciona com o próprio template do modelo, o que o torna a opção mais simples e transparente aqui.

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

Dez mil exemplos de treinamento são mais do que suficientes para uma tarefa tão específica. Uma época leva bem menos de uma hora em uma única GPU moderna com as configurações abaixo. Os 500 exemplos separados servem tanto como conjunto de avaliação do trainer quanto para a nossa avaliação de exact match.

O chat template do Gemma 4 suporta o papel `system` e o renderiza em seu próprio bloco `<|turn>system`. O modo de raciocínio (thinking) vem **desativado** por padrão (`enable_thinking` tem como padrão `false` no template), que é o que queremos para uma saída curta e determinística como SQL.

## Carregando o tokenizer e a configuração de quantização

O Gemma 4 vem com um `AutoProcessor` que agrupa o tokenizer com os processadores de imagem e de áudio. Para uma tarefa só de texto, precisamos apenas do tokenizer dele:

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

As quatro primeiras opções são o QLoRA clássico: pesos em NF4, quantização dupla das escalas e bfloat16 para as multiplicações de matrizes propriamente ditas. `bnb_4bit_quant_storage=torch.bfloat16` define o dtype do tensor que armazena os pesos empacotados de 4 bits. O padrão é `torch.uint8`. Defini-lo como bfloat16 faz as camadas quantizadas parecerem iguais ao resto do modelo, o que ajuda quando, mais tarde, você distribui o treinamento com FSDP. Em uma única GPU, não faz mal nenhum.

## Configurando o LoRA para o Gemma 4

As camadas do decoder do modelo de linguagem usam os nomes de projeção conhecidos: `q_proj`, `k_proj`, `v_proj`, `o_proj` na atenção e `gate_proj`, `up_proj`, `down_proj` no MLP. O problema é que as **vision e audio towers usam os mesmos nomes**, então uma lista simples de `target_modules` também as pegaria. Lá, essas projeções estão encapsuladas em módulos `Gemma4ClippableLinear`, que o LoRA não consegue adaptar, então `get_peft_model` lançaria um erro. `exclude_modules` aceita uma expressão regular e as filtra:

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

Mirar nas sete projeções em vez de apenas na atenção dá ao adapter mais capacidade com um aumento modesto de parâmetros. É o padrão no próprio guia de QLoRA do Gemma 4 do Google e costuma treinar mais rápido para tarefas de saída estruturada, como SQL.

## Medindo a baseline

Antes de treinar qualquer coisa, meça como o modelo base se sai. Caso contrário, você não tem como saber se o fine-tuning ajudou. Usamos **exact match normalizado**: removemos os blocos de código Markdown, colapsamos os espaços em branco, tiramos um ponto e vírgula final e comparamos sem diferenciar maiúsculas de minúsculas. É uma métrica rigorosa, já que duas queries diferentes podem estar igualmente corretas, mas é barata e muda de forma clara quando o modelo aprende o estilo do dataset.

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

Agora carregue o modelo base em 4 bits e avalie-o nos primeiros 100 exemplos separados:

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

Espere uma pontuação baixa. Modelos instruction-tuned muitas vezes escrevem um SQL bom que, mesmo assim, não bate exatamente com a referência: eles o envolvem em explicações, escolhem aliases diferentes ou o formatam em várias linhas. O fine-tuning ensina ao modelo o contrato de saída que você realmente quer.

## Treinando com o SFTTrainer

O TRL pode carregar o modelo para você. Passe o id do modelo como string junto com `quantization_config` e `peft_config`, e o `SFTTrainer` carrega o checkpoint em 4 bits, o envolve com o adapter LoRA e prepara o dataset.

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

Algumas dessas configurações são fáceis de errar:

- **`model_init_kwargs={"dtype": torch.bfloat16}`**: quando o `SFTTrainer` carrega um modelo a partir de uma string, ele usa **float32** por padrão, a menos que você passe um `dtype`. Isso é diferente do `from_pretrained` puro no Transformers 5, que infere o dtype a partir da config. Sem essa linha, as partes não quantizadas do modelo (normalizações, embeddings, a cabeça de saída) ficariam em float32 e usariam muito mais memória. Os próprios pesos do LoRA são convertidos para bfloat16 pelo TRL de qualquer forma quando você treina um modelo quantizado com `bf16=True`.
- **`processing_class=tokenizer`**: passar o tokenizer em vez do processor completo diz ao TRL que esta é uma execução só de texto. Se você omitir isso, o TRL carrega um `AutoProcessor` para modelos multimodais.
- **`max_length=1024`**: sequências mais longas que isso são truncadas, mantendo o início (`truncation_mode="keep_start"`). Os schemas deste dataset são curtos, então 1024 tokens deixam bastante espaço. Aumente esse valor para contextos mais longos.
- O **gradient checkpointing** já vem **ativado** por padrão no `SFTConfig` (ao contrário do `TrainingArguments`), o que é uma grande parte do motivo de isso caber em uma GPU pequena.
- **`warmup_steps=0.05`**: no Transformers 5, um float em `[0, 1)` é uma proporção do total de steps, então isso significa 5% de warmup.
- **`optim="paged_adamw_8bit"`** mantém os estados do otimizador em 8 bits e os pagina para a memória da CPU durante picos, um dos truques originais do QLoRA.

O batch size efetivo é `4 × 4 = 16`, então uma época sobre 10.000 exemplos dá cerca de 625 steps do otimizador. Com `eval_strategy="epoch"`, o trainer reporta a `eval_loss` nos 500 exemplos separados ao final. `trainer.save_model()` grava apenas o adapter (`adapter_model.safetensors` e `adapter_config.json`) em `output_dir`, normalmente algumas dezenas de megabytes.

Se faltar memória, reduza `per_device_train_batch_size` para 2 e aumente `gradient_accumulation_steps` para 8. O batch size efetivo continua o mesmo.

## Mesclando o adapter

Você poderia servir o modelo base com o adapter acoplado, mas mesclá-lo te dá um checkpoint padrão que qualquer runtime compatível com Transformers consegue carregar. **Não faça a mesclagem no modelo de 4 bits.** Incorporar `B · A` em pesos quantizados adiciona erro de arredondamento. Recarregue o modelo base em bfloat16 e faça a mesclagem nele:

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

Salvar o **processor**, e não apenas o tokenizer, mantém as configs de pré-processamento de imagem e áudio junto dos pesos. O checkpoint mesclado continua sendo um modelo Gemma 4 multimodal completo. Só mudamos os pesos do modelo de linguagem.

## Avaliando o modelo após o fine-tuning

Rode a mesma avaliação no modelo mesclado para que a comparação seja justa:

```python
merged_model.eval()

sample = dataset["test"][0]
print("Prediction:", generate_sql(merged_model, tokenizer, sample))
print("Reference: ", sample["completion"][0]["content"])

finetuned_score = evaluate(merged_model, tokenizer, dataset["test"])
print(f"Baseline exact match:   {baseline_score:.1%}")
print(f"Fine-tuned exact match: {finetuned_score:.1%}")
```

Observe que a baseline rodou em 4 bits, enquanto o modelo mesclado roda em bfloat16, então parte de qualquer diferença pode vir da precisão. Para uma comparação rigorosa, carregue também o modelo base em bfloat16 para a baseline, se ele couber na memória.

Os números exatos dependem do seu hardware, da seed e dos hiperparâmetros, então rode a avaliação você mesmo em vez de confiar em um número de um post de blog. O que você deve ver qualitativamente: o modelo após o fine-tuning para de adicionar texto e blocos de código e responde com uma única query no estilo do dataset de referência. Só isso já melhora bastante o exact match. Para uma métrica mais tolerante, execute as duas queries contra o schema de `sql_context` no SQLite e compare os conjuntos de resultados.

Para usar o modelo mesclado depois, carregue-o como qualquer outro checkpoint:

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

## Dicas práticas

- **Escalando**: trocar `model_id` para `google/gemma-4-E4B-it` não exige nenhuma outra mudança. Para o modelo denso 31B, o QLoRA continua se aplicando, mas você precisa de uma GPU de 40-80 GB. Reduza o batch size e mantenha o gradient checkpointing ativado.
- **Rank**: `r=16` é um padrão sólido. Se a eval loss estabilizar cedo e as saídas ainda não seguirem o formato, tente `r=32` com `lora_alpha=64`.
- **Overfitting**: em datasets específicos, fique de olho na `eval_loss`. Se ela começar a subir enquanto a loss de treinamento continua caindo, use menos steps ou uma learning rate menor (`1e-4`).
- **Modo de raciocínio**: se a sua tarefa se beneficia de raciocínio, adicione `"chat_template_kwargs": {"enable_thinking": True}` a cada exemplo. O TRL repassa isso para `apply_chat_template`. Depois, coloque o raciocínio no campo `reasoning_content` da mensagem do assistente, como o guia oficial do Google faz com um dataset de raciocínio multilíngue.
- **Enviando para o Hub**: defina `push_to_hub=True` no `SFTConfig` para enviar apenas o adapter, ou chame `merged_model.push_to_hub(...)` para os pesos mesclados.

## Conclusão

O Gemma 4 combina uma licença Apache 2.0 permissiva com checkpoints pequenos o bastante para fazer fine-tuning em uma GPU. Com o stack atual da Hugging Face, todo o fluxo de QLoRA cabe em um punhado de chamadas. O `BitsAndBytesConfig` carrega os pesos em 4 bits. O `LoraConfig` com `exclude_modules` mantém o adapter no modelo de linguagem. O `SFTTrainer` do TRL recebe diretamente o id do modelo, a configuração de quantização e a configuração do PEFT. Um dataset prompt-completion te dá loss apenas na completion sem nenhum collator personalizado.

Os detalhes que mais importam são fáceis de deixar passar: passe um `dtype` bfloat16 via `model_init_kwargs`, exclua as vision e audio towers, meça uma baseline antes de treinar e faça a mesclagem em uma cópia de 16 bits do modelo base, e não na quantizada. Com isso no lugar, a mesma receita funciona para qualquer tarefa específica em que você controla o formato de saída, como SQL, extração de JSON, rótulos de classificação ou respostas de domínio específico.

## Referências

- [Model card do Gemma 4](https://ai.google.dev/gemma/docs/core/model_card_4)
- [Fine-tuning do Gemma usando Hugging Face Transformers e QLoRA (guia oficial)](https://ai.google.dev/gemma/docs/core/huggingface_text_finetune_qlora)
- [Modelos Gemma 4 no Hugging Face Hub](https://huggingface.co/collections/google/gemma-4)
- [Documentação do `SFTTrainer` do TRL](https://huggingface.co/docs/trl/sft_trainer)
- [Documentação do LoRA no PEFT](https://huggingface.co/docs/peft/package_reference/lora)
- [Quantização com bitsandbytes no Transformers](https://huggingface.co/docs/transformers/quantization/bitsandbytes)
- [Código-fonte do TRL](https://github.com/huggingface/trl)
- [Dataset sintético de text-to-SQL da Gretel](https://huggingface.co/datasets/philschmid/gretel-synthetic-text-to-sql)
