---
author: Obed Macallums
pubDatetime: 2024-05-10T10:00:00Z
modDatetime: 2024-05-10T10:00:00Z
title: Advanced Techniques in PyTorch
slug: advanced-techniques-in-pytorch
featured: false
draft: false
tags:
  - pytorch
  - machine-learning
  - deep-learning
  - python
description: A deep dive into advanced techniques in PyTorch to optimize and enhance your deep learning models.
---

## Advanced Techniques in PyTorch

Building on the fundamentals of PyTorch, this guide explores advanced techniques to optimize and enhance your deep learning models. We will cover performance optimizations, custom loss functions, model quantization, distributed training, and deploying PyTorch models in production environments.

## Table of Contents

---

## Setup for the Examples

The snippets in this guide share a small model, a loss function, an optimizer and a data loader. Run this block first so every example works as written, on CPU or GPU. Replace the random data with your own dataset.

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

## 1. Optimizing Model Performance

### Using Mixed Precision Training

Mixed precision training accelerates training while reducing memory usage by using lower precision (float16) computations where possible.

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

On CPU, `enabled=use_amp` turns both the scaler and autocast off, so the same loop still runs in full precision.

### Gradient Accumulation

When dealing with limited GPU memory, accumulate gradients over multiple batches before updating model weights.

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

### Profile-Guided Optimization

Use PyTorch's profiler to identify performance bottlenecks in your model:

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

### Memory Management with Checkpointing

For large models, use gradient checkpointing to reduce memory usage by trading computation for memory:

```python
from torch.utils.checkpoint import checkpoint

def custom_forward(module, x):
    return module(x)

# Recompute model.fc1 during the backward pass instead of storing its activations
hidden = checkpoint(custom_forward, model.fc1, inputs, use_reentrant=False)
```

Pass `use_reentrant=False` explicitly: it is the recommended variant, and recent PyTorch versions warn when the argument is missing.

---

## 2. Custom Loss Functions

PyTorch allows you to define custom loss functions by subclassing `nn.Module` or using simple functions.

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

## 3. Transfer Learning with Pretrained Models

Instead of training from scratch, leverage pretrained models from `torchvision.models`.

```python
from torchvision import models
import torch.nn as nn

# `weights=` replaces the deprecated `pretrained=True`
resnet = models.resnet50(weights=models.ResNet50_Weights.DEFAULT)
for param in resnet.parameters():
    param.requires_grad = False  # Freeze layers

resnet.fc = nn.Linear(resnet.fc.in_features, 10)  # Modify the last layer
```

Fine-tune specific layers by unfreezing them:

```python
for param in resnet.layer4.parameters():
    param.requires_grad = True
```

---

## 4. Distributed Training

To speed up training on multiple GPUs, use PyTorch’s `DistributedDataParallel` (DDP):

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

### Horovod Integration for Distributed Training

Horovod offers an alternative approach to distributed training:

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

## 5. Quantization for Model Efficiency

Quantization reduces model size and speeds up inference by converting weights to lower precision (e.g., int8).

```python
import torch.ao.quantization

quantized_model = torch.ao.quantization.quantize_dynamic(
    model.cpu(), {torch.nn.Linear}, dtype=torch.qint8
)
model.to(device)  # move the original model back for the next examples
```

Dynamic quantization runs on CPU. Recent PyTorch releases mark `torch.ao.quantization` as deprecated in favor of the [torchao](https://github.com/pytorch/ao) library, so check which one your PyTorch version recommends before adopting it in production.

### Post-Training Pruning

Prune redundant weights to create sparse models:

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

## 6. Exporting and Deploying PyTorch Models

### Saving and Loading Models for Deployment

`torch.export` captures the model as a self-contained graph that can be loaded without the original Python class. It replaces TorchScript (`torch.jit.script`), which recent PyTorch versions mark as deprecated:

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

### Serving the Model

TorchServe, which older tutorials recommend, is no longer maintained: its GitHub repository was archived in August 2025. For an HTTP API, wrap the loaded model in a web framework. [Serving ML Models in Production with FastAPI + ONNX](/posts/serving-ml-models-fastapi-onnx/) walks through a complete example.

---

## 7. Model Ensembles

Combine multiple models for improved prediction accuracy:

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

## 8. Using Hooks for Feature Extraction and Debugging

Hooks allow inspection and modification of inputs/outputs during forward and backward passes:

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

## 9. Learning Rate Schedulers

Dynamic learning rate adjustment improves training stability and convergence:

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

`OneCycleLR` is different: it changes the learning rate on every batch, so create it with the number of steps and call `scheduler.step()` right after each `optimizer.step()`, inside the batch loop:

```python
scheduler = OneCycleLR(
    optimizer, max_lr=0.01, steps_per_epoch=len(dataloader), epochs=num_epochs
)
```

---

## Conclusion

By implementing these advanced PyTorch techniques, you can significantly improve your deep learning workflows. From optimizing training efficiency and leveraging pretrained models to scaling up with distributed training and deploying efficiently in production, these methods represent the cutting edge of deep learning practices. The combination of mixed precision training, gradient accumulation, custom loss functions, and model quantization provides a powerful toolkit for tackling complex machine learning challenges. Remember to profile your models, monitor performance metrics, and iterate on these techniques to find the optimal configuration for your specific use case. Keep experimenting with these strategies to enhance the performance, efficiency, and scalability of your deep learning projects.
