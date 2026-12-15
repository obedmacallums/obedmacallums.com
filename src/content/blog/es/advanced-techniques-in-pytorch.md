---
author: Obed Macallums
pubDatetime: 2024-05-10T10:00:00Z
modDatetime: 2024-05-10T10:00:00Z
title: "Técnicas avanzadas en PyTorch"
featured: false
draft: false
tags:
  - pytorch
  - machine-learning
  - deep-learning
  - python
description: "Una mirada a fondo a técnicas avanzadas de PyTorch para optimizar y mejorar tus modelos de deep learning."
translationOf: "advanced-techniques-in-pytorch"
sourceHash: "94a4e3148a5daeaa7138a93533ae17cc017bba9babbdc6d36faa4a276a37f09e"
translatedAt: "2026-12-15T06:45:59.426Z"
---

## Técnicas avanzadas en PyTorch

Partiendo de los fundamentos de PyTorch, esta guía explora técnicas avanzadas para optimizar y mejorar tus modelos de deep learning. Veremos optimizaciones de rendimiento, funciones de pérdida personalizadas, cuantización de modelos, entrenamiento distribuido y el despliegue de modelos de PyTorch en entornos de producción.

## Tabla de contenidos

---

## Configuración para los ejemplos

Los fragmentos de esta guía comparten un modelo pequeño, una función de pérdida, un optimizador y un cargador de datos. Ejecuta primero este bloque para que todos los ejemplos funcionen tal como están escritos, en CPU o GPU. Reemplaza los datos aleatorios por tu propio conjunto de datos.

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

## 1. Optimizar el rendimiento del modelo

### Usar entrenamiento con precisión mixta

El entrenamiento con precisión mixta acelera el entrenamiento y reduce el uso de memoria al realizar cálculos con menor precisión (float16) siempre que sea posible.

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

En CPU, `enabled=use_amp` desactiva tanto el scaler como autocast, de modo que el mismo bucle sigue ejecutándose con precisión completa.

### Acumulación de gradientes

Cuando la memoria de la GPU es limitada, acumula los gradientes a lo largo de varios lotes antes de actualizar los pesos del modelo.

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

### Optimización guiada por perfilado

Usa el profiler de PyTorch para identificar los cuellos de botella de rendimiento de tu modelo:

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

### Gestión de memoria con checkpointing

En modelos grandes, usa gradient checkpointing para reducir el uso de memoria a cambio de más cómputo:

```python
from torch.utils.checkpoint import checkpoint

def custom_forward(module, x):
    return module(x)

# Recompute model.fc1 during the backward pass instead of storing its activations
hidden = checkpoint(custom_forward, model.fc1, inputs, use_reentrant=False)
```

Pasa `use_reentrant=False` de forma explícita: es la variante recomendada, y las versiones recientes de PyTorch muestran una advertencia cuando falta el argumento.

---

## 2. Funciones de pérdida personalizadas

PyTorch te permite definir funciones de pérdida personalizadas heredando de `nn.Module` o usando funciones simples.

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

## 3. Transfer learning con modelos preentrenados

En lugar de entrenar desde cero, aprovecha los modelos preentrenados de `torchvision.models`.

```python
from torchvision import models
import torch.nn as nn

# `weights=` replaces the deprecated `pretrained=True`
resnet = models.resnet50(weights=models.ResNet50_Weights.DEFAULT)
for param in resnet.parameters():
    param.requires_grad = False  # Freeze layers

resnet.fc = nn.Linear(resnet.fc.in_features, 10)  # Modify the last layer
```

Ajusta capas específicas descongelándolas:

```python
for param in resnet.layer4.parameters():
    param.requires_grad = True
```

---

## 4. Entrenamiento distribuido

Para acelerar el entrenamiento en varias GPU, usa `DistributedDataParallel` (DDP) de PyTorch:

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

### Integración con Horovod para entrenamiento distribuido

Horovod ofrece un enfoque alternativo para el entrenamiento distribuido:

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

## 5. Cuantización para la eficiencia del modelo

La cuantización reduce el tamaño del modelo y acelera la inferencia al convertir los pesos a una precisión menor (por ejemplo, int8).

```python
import torch.ao.quantization

quantized_model = torch.ao.quantization.quantize_dynamic(
    model.cpu(), {torch.nn.Linear}, dtype=torch.qint8
)
model.to(device)  # move the original model back for the next examples
```

La cuantización dinámica se ejecuta en CPU. Las versiones recientes de PyTorch marcan `torch.ao.quantization` como obsoleto en favor de la biblioteca [torchao](https://github.com/pytorch/ao), así que verifica cuál recomienda tu versión de PyTorch antes de adoptarla en producción.

### Poda posterior al entrenamiento

Poda los pesos redundantes para crear modelos dispersos:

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

## 6. Exportar y desplegar modelos de PyTorch

### Guardar y cargar modelos para el despliegue

`torch.export` captura el modelo como un grafo autocontenido que se puede cargar sin la clase original de Python. Reemplaza a TorchScript (`torch.jit.script`), que las versiones recientes de PyTorch marcan como obsoleto:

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

### Servir el modelo

TorchServe, que recomiendan los tutoriales más antiguos, ya no tiene mantenimiento: su repositorio de GitHub se archivó en agosto de 2025. Para una API HTTP, envuelve el modelo cargado en un framework web. [Serving ML Models in Production with FastAPI + ONNX](/posts/serving-ml-models-fastapi-onnx/) presenta un ejemplo completo paso a paso.

---

## 7. Ensambles de modelos

Combina varios modelos para mejorar la precisión de las predicciones:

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

## 8. Usar hooks para extracción de características y depuración

Los hooks permiten inspeccionar y modificar las entradas y salidas durante las pasadas hacia adelante y hacia atrás:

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

## 9. Programadores de tasa de aprendizaje

El ajuste dinámico de la tasa de aprendizaje mejora la estabilidad y la convergencia del entrenamiento:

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

`OneCycleLR` es distinto: cambia la tasa de aprendizaje en cada lote, así que créalo con el número de pasos y llama a `scheduler.step()` justo después de cada `optimizer.step()`, dentro del bucle de lotes:

```python
scheduler = OneCycleLR(
    optimizer, max_lr=0.01, steps_per_epoch=len(dataloader), epochs=num_epochs
)
```

---

## Conclusión

Al implementar estas técnicas avanzadas de PyTorch, puedes mejorar considerablemente tus flujos de trabajo de deep learning. Desde optimizar la eficiencia del entrenamiento y aprovechar modelos preentrenados hasta escalar con entrenamiento distribuido y desplegar de forma eficiente en producción, estos métodos representan lo más avanzado de las prácticas de deep learning. La combinación de entrenamiento con precisión mixta, acumulación de gradientes, funciones de pérdida personalizadas y cuantización de modelos ofrece un potente conjunto de herramientas para afrontar desafíos complejos de machine learning. Recuerda perfilar tus modelos, monitorear las métricas de rendimiento e iterar sobre estas técnicas para encontrar la configuración óptima para tu caso de uso específico. Sigue experimentando con estas estrategias para mejorar el rendimiento, la eficiencia y la escalabilidad de tus proyectos de deep learning.
