---
author: Obed Macallums
pubDatetime: 2024-05-10T10:00:00Z
modDatetime: 2024-05-10T10:00:00Z
title: "Técnicas avançadas em PyTorch"
featured: false
draft: false
tags:
  - pytorch
  - machine-learning
  - deep-learning
  - python
description: "Um mergulho profundo em técnicas avançadas de PyTorch para otimizar e aprimorar seus modelos de deep learning."
translationOf: "advanced-techniques-in-pytorch"
sourceHash: "94a4e3148a5daeaa7138a93533ae17cc017bba9babbdc6d36faa4a276a37f09e"
translatedAt: "2026-12-15T06:45:59.426Z"
---

## Técnicas avançadas em PyTorch

Partindo dos fundamentos do PyTorch, este guia explora técnicas avançadas para otimizar e aprimorar seus modelos de deep learning. Vamos abordar otimizações de desempenho, funções de perda personalizadas, quantização de modelos, treinamento distribuído e o deploy de modelos PyTorch em ambientes de produção.

## Índice

---

## Configuração para os exemplos

Os trechos deste guia compartilham um modelo pequeno, uma função de perda, um otimizador e um data loader. Execute este bloco primeiro para que todos os exemplos funcionem como estão escritos, em CPU ou GPU. Substitua os dados aleatórios pelo seu próprio dataset.

```python
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset

device = "cuda" if torch.cuda.is_available() else "cpu"


class SmallNet(nn.Module):
    def __init__(self, in_features=20, hidden=64, num_classes=2):
        super().__init__()
        self.fc1 = nn.Linear(in_features, hidden)
        self.fc2 = nn.Linear(hidden, num_classes)

    def forward(self, x):
        return self.fc2(torch.relu(self.fc1(x)))


model = SmallNet().to(device)
criterion = nn.CrossEntropyLoss()
optimizer = optim.SGD(model.parameters(), lr=0.01)

# Random data: 256 samples with 20 features and 2 classes
dataset = TensorDataset(torch.randn(256, 20), torch.randint(0, 2, (256,)))
dataloader = DataLoader(dataset, batch_size=32, shuffle=True)
```

---

## 1. Otimizando o desempenho do modelo

### Usando treinamento com precisão mista

O treinamento com precisão mista acelera o treinamento e reduz o uso de memória ao usar cálculos de menor precisão (float16) sempre que possível.

```python
# torch.amp replaces the older torch.cuda.amp API
use_amp = device == "cuda"
scaler = torch.amp.GradScaler(device, enabled=use_amp)

for inputs, targets in dataloader:
    inputs, targets = inputs.to(device), targets.to(device)
    optimizer.zero_grad()
    with torch.autocast(device_type=device, dtype=torch.float16, enabled=use_amp):
        outputs = model(inputs)
        loss = criterion(outputs, targets)

    scaler.scale(loss).backward()
    scaler.step(optimizer)
    scaler.update()
```

Na CPU, `enabled=use_amp` desativa tanto o scaler quanto o autocast, então o mesmo loop continua rodando em precisão total.

### Acumulação de gradientes

Quando a memória da GPU é limitada, acumule os gradientes ao longo de vários batches antes de atualizar os pesos do modelo.

```python
accumulation_steps = 4
optimizer.zero_grad()
for i, (inputs, targets) in enumerate(dataloader):
    inputs, targets = inputs.to(device), targets.to(device)
    outputs = model(inputs)
    loss = criterion(outputs, targets) / accumulation_steps
    loss.backward()

    # Also step on the last batch so leftover gradients are not lost
    if (i + 1) % accumulation_steps == 0 or i + 1 == len(dataloader):
        optimizer.step()
        optimizer.zero_grad()
```

### Otimização guiada por profiling

Use o profiler do PyTorch para identificar gargalos de desempenho no seu modelo:

```python
from torch.profiler import profile, record_function, ProfilerActivity

activities = [ProfilerActivity.CPU]
if device == "cuda":
    activities.append(ProfilerActivity.CUDA)

inputs, targets = next(iter(dataloader))
inputs, targets = inputs.to(device), targets.to(device)

with profile(activities=activities) as prof:
    with record_function("model_inference"):
        outputs = model(inputs)
        loss = criterion(outputs, targets)

sort_key = "cuda_time_total" if device == "cuda" else "cpu_time_total"
print(prof.key_averages().table(sort_by=sort_key, row_limit=10))
```

### Gerenciamento de memória com checkpointing

Para modelos grandes, use gradient checkpointing para reduzir o uso de memória, trocando computação por memória:

```python
from torch.utils.checkpoint import checkpoint

def custom_forward(module, x):
    return module(x)

# Recompute model.fc1 during the backward pass instead of storing its activations
hidden = checkpoint(custom_forward, model.fc1, inputs, use_reentrant=False)
```

Passe `use_reentrant=False` explicitamente: é a variante recomendada, e as versões recentes do PyTorch emitem um aviso quando o argumento está ausente.

---

## 2. Funções de perda personalizadas

O PyTorch permite definir funções de perda personalizadas criando uma subclasse de `nn.Module` ou usando funções simples.

```python
import torch
import torch.nn as nn

class CustomLoss(nn.Module):
    def __init__(self):
        super(CustomLoss, self).__init__()

    def forward(self, y_pred, y_true):
        return torch.mean((y_pred - y_true)**2 / (y_true + 1))  # Example custom loss
```

---

## 3. Transfer learning com modelos pré-treinados

Em vez de treinar do zero, aproveite os modelos pré-treinados de `torchvision.models`.

```python
from torchvision import models
import torch.nn as nn

# `weights=` replaces the deprecated `pretrained=True`
resnet = models.resnet50(weights=models.ResNet50_Weights.DEFAULT)
for param in resnet.parameters():
    param.requires_grad = False  # Freeze layers

resnet.fc = nn.Linear(resnet.fc.in_features, 10)  # Modify the last layer
```

Faça o fine-tuning de camadas específicas descongelando-as:

```python
for param in resnet.layer4.parameters():
    param.requires_grad = True
```

---

## 4. Treinamento distribuído

Para acelerar o treinamento em várias GPUs, use o `DistributedDataParallel` (DDP) do PyTorch:

```python
import os

import torch.distributed as dist
from torch.nn.parallel import DistributedDataParallel as DDP

# Launch with: torchrun --nproc_per_node=<num_gpus> train.py
# torchrun sets LOCAL_RANK for each process
rank = int(os.environ["LOCAL_RANK"])
torch.cuda.set_device(rank)

# Initialize process group
dist.init_process_group(backend="nccl")

# Wrap the model
ddp_model = DDP(model.to(rank), device_ids=[rank])
```

### Integração com Horovod para treinamento distribuído

O Horovod oferece uma abordagem alternativa para o treinamento distribuído:

```python
import horovod.torch as hvd
import torch
import torch.optim as optim

# Initialize Horovod
hvd.init()

# Pin GPU to local rank
torch.cuda.set_device(hvd.local_rank())

# Scale learning rate by number of processes
optimizer = optim.SGD(model.parameters(), lr=0.001 * hvd.size())

# Wrap optimizer with Horovod
optimizer = hvd.DistributedOptimizer(optimizer)

# Broadcast parameters from rank 0 to all other processes
hvd.broadcast_parameters(model.state_dict(), root_rank=0)
```

---

## 5. Quantização para eficiência do modelo

A quantização reduz o tamanho do modelo e acelera a inferência ao converter os pesos para uma precisão menor (por exemplo, int8).

```python
import torch.ao.quantization

quantized_model = torch.ao.quantization.quantize_dynamic(
    model.cpu(), {torch.nn.Linear}, dtype=torch.qint8
)
model.to(device)  # move the original model back for the next examples
```

A quantização dinâmica roda na CPU. As versões recentes do PyTorch marcam `torch.ao.quantization` como obsoleto em favor da biblioteca [torchao](https://github.com/pytorch/ao), então verifique qual delas a sua versão do PyTorch recomenda antes de adotá-la em produção.

### Pruning pós-treinamento

Faça o pruning de pesos redundantes para criar modelos esparsos:

```python
import torch.nn.utils.prune as prune

# Apply pruning to the linear layers of SmallNet
parameters_to_prune = [
    (model.fc1, 'weight'),
    (model.fc2, 'weight'),
]

# Prune 30% of connections by magnitude
for module, param_name in parameters_to_prune:
    prune.l1_unstructured(module, name=param_name, amount=0.3)

# Make pruning permanent
for module, param_name in parameters_to_prune:
    prune.remove(module, param_name)
```

---

## 6. Exportando e fazendo o deploy de modelos PyTorch

### Salvando e carregando modelos para deploy

O `torch.export` captura o modelo como um grafo autocontido que pode ser carregado sem a classe Python original. Ele substitui o TorchScript (`torch.jit.script`), que as versões recentes do PyTorch marcam como obsoleto:

```python
model.eval()
example_inputs = (torch.randn(2, 20, device=device),)

# Let the batch dimension vary at inference time
batch = torch.export.Dim("batch")
exported = torch.export.export(model, example_inputs, dynamic_shapes={"x": {0: batch}})

# Save model
torch.export.save(exported, "model.pt2")

# Load model
deployed_model = torch.export.load("model.pt2").module()
print(deployed_model(torch.randn(8, 20, device=device)).shape)  # torch.Size([8, 2])
```

### Servindo o modelo

O TorchServe, recomendado por tutoriais mais antigos, não é mais mantido: seu repositório no GitHub foi arquivado em agosto de 2025. Para uma API HTTP, envolva o modelo carregado em um framework web. [Servindo modelos de ML em produção com FastAPI + ONNX](/posts/serving-ml-models-fastapi-onnx/) mostra um exemplo completo.

---

## 7. Ensembles de modelos

Combine vários modelos para melhorar a precisão das predições:

```python
class ModelEnsemble(nn.Module):
    def __init__(self, models):
        super(ModelEnsemble, self).__init__()
        self.models = nn.ModuleList(models)

    def forward(self, x):
        # Average predictions from all models
        outputs = [m(x) for m in self.models]
        return torch.stack(outputs).mean(0)

# Create an ensemble from multiple trained models
# (here three fresh SmallNet instances, in practice your trained checkpoints)
model1, model2, model3 = (SmallNet().to(device) for _ in range(3))
ensemble = ModelEnsemble([model1, model2, model3])
```

---

## 8. Usando hooks para extração de features e depuração

Os hooks permitem inspecionar e modificar entradas/saídas durante os passes forward e backward:

```python
activation = {}
def get_activation(name):
    def hook(model, input, output):
        activation[name] = output.detach()
    return hook

# Register hooks on specific layers of the ResNet from section 3
resnet.eval()
resnet.layer1[0].conv1.register_forward_hook(get_activation('layer1.0.conv1'))
resnet.layer2[0].conv1.register_forward_hook(get_activation('layer2.0.conv1'))

# Run forward pass on one 224x224 RGB image
input_image = torch.randn(1, 3, 224, 224)
output = resnet(input_image)

# Access stored activations
layer1_activation = activation['layer1.0.conv1']
```

---

## 9. Schedulers de taxa de aprendizado

O ajuste dinâmico da taxa de aprendizado melhora a estabilidade e a convergência do treinamento:

```python
from torch.optim.lr_scheduler import StepLR, CosineAnnealingLR, OneCycleLR

num_epochs = 10

# Pick ONE scheduler per optimizer: several schedulers on the same optimizer
# would all overwrite its learning rate.

# Step decay: multiply the LR by 0.1 every 30 epochs
# scheduler = StepLR(optimizer, step_size=30, gamma=0.1)

# Cosine annealing over the whole run
scheduler = CosineAnnealingLR(optimizer, T_max=num_epochs)

# Usage in training loop: epoch-based schedulers step once per epoch
for epoch in range(num_epochs):
    model.train()
    for inputs, targets in dataloader:
        inputs, targets = inputs.to(device), targets.to(device)
        optimizer.zero_grad()
        loss = criterion(model(inputs), targets)
        loss.backward()
        optimizer.step()
    scheduler.step()  # Update learning rate

    # Print current learning rate
    current_lr = optimizer.param_groups[0]["lr"]
    print(f"Epoch {epoch}, LR: {current_lr:.6f}")
```

O `OneCycleLR` é diferente: ele altera a taxa de aprendizado a cada batch, então crie-o com o número de passos e chame `scheduler.step()` logo após cada `optimizer.step()`, dentro do loop de batches:

```python
scheduler = OneCycleLR(
    optimizer, max_lr=0.01, steps_per_epoch=len(dataloader), epochs=num_epochs
)
```

---

## Conclusão

Ao implementar essas técnicas avançadas de PyTorch, você pode melhorar significativamente seus fluxos de trabalho de deep learning. Da otimização da eficiência do treinamento e do aproveitamento de modelos pré-treinados até a escalabilidade com treinamento distribuído e o deploy eficiente em produção, esses métodos representam o estado da arte das práticas de deep learning. A combinação de treinamento com precisão mista, acumulação de gradientes, funções de perda personalizadas e quantização de modelos oferece um conjunto poderoso de ferramentas para enfrentar desafios complexos de machine learning. Lembre-se de fazer o profiling dos seus modelos, monitorar as métricas de desempenho e iterar sobre essas técnicas para encontrar a configuração ideal para o seu caso de uso. Continue experimentando essas estratégias para melhorar o desempenho, a eficiência e a escalabilidade dos seus projetos de deep learning.
