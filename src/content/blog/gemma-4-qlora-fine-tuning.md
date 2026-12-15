---
author: Obed Macallums
pubDatetime: 2026-12-15T16:25:54Z
title: "Fine-tuning Gemma 4 with QLoRA on a Single GPU"
slug: gemma-4-qlora-fine-tuning
featured: false
draft: false
tags:
  - llm
  - lora
  - qlora
  - fine-tuning
  - huggingface
  - gemma
description:
  Fine-tune Google's Apache 2.0 Gemma 4 models with 4-bit QLoRA using Transformers, PEFT and TRL. Learn how to format a prompt-completion dataset so the loss covers only the answer, train with SFTTrainer, measure the improvement against the base model, and merge the adapter into a standalone checkpoint.
---

Google released **Gemma 4** in 2026 under the **Apache 2.0** license, so you can fine-tune it, ship it and sell products built on it without a custom usage policy. The smaller checkpoints are also small enough to fine-tune with **QLoRA** on a single consumer or cloud GPU. In this tutorial we take the instruction-tuned `google/gemma-4-E2B-it` model, teach it to turn natural-language questions into SQL, and walk through the full workflow: formatting the dataset, completion-only loss, 4-bit training with TRL's `SFTTrainer`, a before/after evaluation and merging the adapter.

If LoRA and QLoRA are new to you, read [Fine-tuning LLMs with LoRA: A Practical Guide](/posts/fine-tuning-llms-with-lora/) first. That post explains the low-rank math and the NF4 data type. Here we focus on what is specific to Gemma 4 and to the current Hugging Face stack.

## Table of Contents

## The Gemma 4 Family

Gemma 4 comes in five sizes, each with a pre-trained and an instruction-tuned (`-it`) checkpoint on the Hugging Face Hub:

| Model         | Hub id (instruction-tuned) | Context | Modalities          |
| ------------- | -------------------------- | ------- | ------------------- |
| E2B           | `google/gemma-4-E2B-it`    | 128K    | Text, image, audio  |
| E4B           | `google/gemma-4-E4B-it`    | 128K    | Text, image, audio  |
| 12B Unified   | `google/gemma-4-12B-it`    | 256K    | Text, image, audio  |
| 26B A4B (MoE) | `google/gemma-4-26B-A4B-it` | 256K   | Text, image         |
| 31B (Dense)   | `google/gemma-4-31B-it`    | 256K    | Text, image         |

A few points matter for fine-tuning:

- **The "E" models are multimodal.** Even E2B ships a vision tower and an audio tower next to the language model. For a text-only task we want LoRA on the language model only, so we exclude those towers explicitly.
- **They load as `Gemma4ForConditionalGeneration`.** In Transformers, the `gemma4` model type maps to `Gemma4ForConditionalGeneration` for both `AutoModelForCausalLM` and `AutoModelForMultimodalLM`, so the same weights work with either auto class.
- **The 26B A4B model is a Mixture-of-Experts.** Its experts are stored as fused parameters rather than separate `nn.Linear` layers, so plain `target_modules` LoRA behaves differently there. Start with E2B or E4B, then move up to the 31B dense model if you have the memory.

We use **E2B** throughout because it fits comfortably in 4-bit on a 16 GB GPU. Switching to E4B is a one-line change.

## Setting Up the Environment

Gemma 4 needs a recent Transformers 5.x release. The official Gemma QLoRA guide asks for `transformers>=5.10.1` and `peft>=0.19.0`. This post was checked against the TRL 1.20 source, which is where `SFTTrainer` accepts a `quantization_config` argument directly:

```bash
pip install -U "transformers>=5.10.1" "trl>=1.20.0" "peft>=0.19.0" accelerate datasets bitsandbytes
```

You need a CUDA GPU with **bfloat16** support (Ampere or newer, for example an RTX 3090/4090, A10G, L4 or A100), because `bitsandbytes` 4-bit kernels run on CUDA and we compute in bfloat16.

Gemma 4 is Apache 2.0 licensed, so you only need to log in to the Hub if you want to push your adapter:

```bash
hf auth login
```

## Preparing a Text-to-SQL Dataset

We use `philschmid/gretel-synthetic-text-to-sql`, a synthetic dataset where each row has a database schema (`sql_context`), a question (`sql_prompt`) and the reference query (`sql`). It is a good fine-tuning target because the expected output is short, structured and easy to score automatically.

### The Prompt-Completion Format

TRL's `SFTTrainer` understands several dataset formats. The one we want is **conversational prompt-completion**: each example has a `prompt` (a list of messages) and a `completion` (the assistant message we want the model to learn).

This format matters for the loss. In `SFTConfig`, `completion_only_loss` defaults to `None`, which means: *if the dataset has `prompt` and `completion` columns, compute the loss only on the completion tokens*. The trainer tokenizes the prompt alone with `add_generation_prompt=True`, tokenizes prompt + completion, and builds a `completion_mask` that zeroes out the prompt part. The model is never penalized for "predicting" the schema or the question, only for the SQL it writes.

The alternative, `assistant_only_loss=True` on a `messages` dataset, relies on `{% generation %}` markers in the chat template. Gemma 4's template does not include them, so TRL has to swap in a patched training template behind the scenes. Prompt-completion works with the model's own template, which makes it the simpler and more transparent choice here.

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

Ten thousand training examples are plenty for a task this narrow. One epoch takes well under an hour on a single modern GPU at the settings below. The 500 held-out examples serve both as the trainer's eval set and for our exact-match evaluation.

Gemma 4's chat template supports a `system` role and renders it in its own `<|turn>system` block. Thinking mode is **off** by default (`enable_thinking` defaults to `false` in the template), which is what we want for a short, deterministic output like SQL.

## Loading the Tokenizer and the Quantization Config

Gemma 4 ships an `AutoProcessor` that bundles the tokenizer with the image and audio processors. For a text-only task we only need its tokenizer:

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

The first four options are classic QLoRA: NF4 weights, double quantization of the scales, and bfloat16 for the actual matrix multiplications. `bnb_4bit_quant_storage=torch.bfloat16` sets the dtype of the tensor that holds the packed 4-bit weights. It defaults to `torch.uint8`. Setting it to bfloat16 makes the quantized layers look like the rest of the model, which helps when you later shard training with FSDP. On a single GPU it is harmless.

## Configuring LoRA for Gemma 4

The language model's decoder layers use the familiar projection names: `q_proj`, `k_proj`, `v_proj`, `o_proj` in attention and `gate_proj`, `up_proj`, `down_proj` in the MLP. The catch is that the **vision and audio towers use the same names**, so a plain `target_modules` list would also match them. There those projections are wrapped in `Gemma4ClippableLinear` modules, which LoRA cannot adapt, so `get_peft_model` would raise an error. `exclude_modules` takes a regular expression and filters those out:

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

Targeting all seven projections instead of only attention gives the adapter more capacity for a modest increase in parameters. It is the default in Google's own Gemma 4 QLoRA guide and usually trains faster for structured output tasks like SQL.

## Measuring the Baseline

Before training anything, measure how the base model does. Otherwise you cannot tell whether fine-tuning helped. We use **normalized exact match**: strip Markdown code fences, collapse whitespace, drop a trailing semicolon and compare case-insensitively. It is a strict metric, since two different queries can be equally correct, but it is cheap and moves clearly when the model learns the dataset's style.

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

Now load the base model in 4-bit and score it on the first 100 held-out examples:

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

Expect a low score. Instruction-tuned models often write good SQL that still doesn't match the reference exactly: they wrap it in explanations, pick different aliases or format it over several lines. Fine-tuning teaches the model the output contract you actually want.

## Training with SFTTrainer

TRL can load the model for you. Pass the model id as a string together with `quantization_config` and `peft_config`, and `SFTTrainer` loads the checkpoint in 4-bit, wraps it with the LoRA adapter and prepares the dataset.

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

A few of these settings are easy to get wrong:

- **`model_init_kwargs={"dtype": torch.bfloat16}`**: when `SFTTrainer` loads a model from a string, it defaults to **float32** unless you pass a `dtype`. That differs from plain `from_pretrained` in Transformers 5, which infers the dtype from the config. Without this line, the non-quantized parts of the model (norms, embeddings, the output head) would sit in float32 and use far more memory. The LoRA weights themselves are cast to bfloat16 by TRL anyway when you train a quantized model with `bf16=True`.
- **`processing_class=tokenizer`**: passing the tokenizer rather than the full processor tells TRL this is a text-only run. If you omit it, TRL loads an `AutoProcessor` for multimodal models.
- **`max_length=1024`**: sequences longer than this are truncated, keeping the start (`truncation_mode="keep_start"`). Schemas in this dataset are short, so 1024 tokens leaves plenty of room. Raise it for longer contexts.
- **Gradient checkpointing** is already **on** by default in `SFTConfig` (unlike `TrainingArguments`), which is a big part of why this fits on a small GPU.
- **`warmup_steps=0.05`**: in Transformers 5, a float in `[0, 1)` is a ratio of the total steps, so this means 5% warmup.
- **`optim="paged_adamw_8bit"`** keeps optimizer states in 8-bit and pages them to CPU memory during spikes, one of the original QLoRA tricks.

The effective batch size is `4 × 4 = 16`, so one epoch over 10,000 examples is about 625 optimizer steps. With `eval_strategy="epoch"` the trainer reports `eval_loss` on the 500 held-out examples at the end. `trainer.save_model()` writes only the adapter (`adapter_model.safetensors` and `adapter_config.json`) to `output_dir`, typically a few dozen megabytes.

If you run out of memory, lower `per_device_train_batch_size` to 2 and raise `gradient_accumulation_steps` to 8. The effective batch size stays the same.

## Merging the Adapter

You could serve the base model with the adapter attached, but merging gives you a standard checkpoint that any Transformers-compatible runtime can load. **Do not merge into the 4-bit model.** Folding `B · A` into quantized weights adds rounding error. Reload the base model in bfloat16 and merge there:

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

Saving the **processor**, not only the tokenizer, keeps the image and audio preprocessing configs next to the weights. The merged checkpoint is still a complete multimodal Gemma 4 model. We only changed its language-model weights.

## Evaluating the Fine-tuned Model

Run the same evaluation on the merged model so the comparison is apples to apples:

```python
merged_model.eval()

sample = dataset["test"][0]
print("Prediction:", generate_sql(merged_model, tokenizer, sample))
print("Reference: ", sample["completion"][0]["content"])

finetuned_score = evaluate(merged_model, tokenizer, dataset["test"])
print(f"Baseline exact match:   {baseline_score:.1%}")
print(f"Fine-tuned exact match: {finetuned_score:.1%}")
```

Note that the baseline ran in 4-bit while the merged model runs in bfloat16, so part of any difference can come from precision. For a strict comparison, also load the base model in bfloat16 for the baseline, if it fits in memory.

The exact numbers depend on your hardware, seed and hyperparameters, so run the evaluation yourself rather than trusting a figure from a blog post. What you should see qualitatively: the fine-tuned model stops adding prose and code fences and answers with a single query in the reference dataset's style. That alone moves exact match a lot. For a more forgiving metric, execute both queries against the `sql_context` schema in SQLite and compare the result sets.

To use the merged model later, load it like any other checkpoint:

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

## Practical Tips

- **Scaling up**: switching `model_id` to `google/gemma-4-E4B-it` needs no other change. For the 31B dense model, QLoRA still applies but you need a 40-80 GB GPU. Lower the batch size and keep gradient checkpointing on.
- **Rank**: `r=16` is a solid default. If eval loss plateaus early and outputs still miss the format, try `r=32` with `lora_alpha=64`.
- **Overfitting**: on narrow datasets, watch `eval_loss`. If it starts rising while training loss keeps dropping, use fewer steps or a smaller learning rate (`1e-4`).
- **Thinking mode**: if your task benefits from reasoning, add `"chat_template_kwargs": {"enable_thinking": True}` to each example. TRL forwards it to `apply_chat_template`. Then put the reasoning in the assistant message's `reasoning_content` field, as Google's official guide does with a multilingual reasoning dataset.
- **Pushing to the Hub**: set `push_to_hub=True` in `SFTConfig` to upload just the adapter, or call `merged_model.push_to_hub(...)` for the merged weights.

## Conclusion

Gemma 4 combines a permissive Apache 2.0 license with checkpoints small enough to fine-tune on one GPU. With the current Hugging Face stack, the whole QLoRA workflow fits in a handful of calls. `BitsAndBytesConfig` loads the weights in 4-bit. `LoraConfig` with `exclude_modules` keeps the adapter on the language model. TRL's `SFTTrainer` takes the model id, quantization config and PEFT config directly. A prompt-completion dataset gives you completion-only loss without any custom collator.

The details that matter most are easy to miss: pass a bfloat16 `dtype` through `model_init_kwargs`, exclude the vision and audio towers, measure a baseline before training, and merge into a 16-bit copy of the base model rather than the quantized one. With those in place, the same recipe works for any narrow task where you control the output format, such as SQL, JSON extraction, classification labels or domain-specific answers.

## References

- [Gemma 4 model card](https://ai.google.dev/gemma/docs/core/model_card_4)
- [Fine-tune Gemma using Hugging Face Transformers and QLoRA (official guide)](https://ai.google.dev/gemma/docs/core/huggingface_text_finetune_qlora)
- [Gemma 4 models on the Hugging Face Hub](https://huggingface.co/collections/google/gemma-4)
- [TRL `SFTTrainer` documentation](https://huggingface.co/docs/trl/sft_trainer)
- [PEFT LoRA documentation](https://huggingface.co/docs/peft/package_reference/lora)
- [Transformers bitsandbytes quantization](https://huggingface.co/docs/transformers/quantization/bitsandbytes)
- [TRL source code](https://github.com/huggingface/trl)
- [Gretel synthetic text-to-SQL dataset](https://huggingface.co/datasets/philschmid/gretel-synthetic-text-to-sql)
