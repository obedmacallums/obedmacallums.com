---
author: Obed Macallums
pubDatetime: 2024-04-27T10:22:00Z
modDatetime: 2024-04-27T10:00:00Z
title: "Primeros pasos con PyTorch"
featured: false
draft: false
tags:
  - pytorch
  - machine-learning
  - deep-learning
  - python
description: "Una guía completa para empezar a usar PyTorch en proyectos de machine learning y deep learning."
translationOf: "getting-started-with-pytorch"
sourceHash: "4e8b303dc4bce48649e3368f2c8ded44c3c47ca710241245d42010d0d62ef309"
translatedAt: "2026-12-15T06:45:59.426Z"
---

### Guía completa de PyTorch

PyTorch es un framework de machine learning de código abierto ampliamente utilizado en aplicaciones de deep learning. Desarrollado por el laboratorio de investigación en IA de Facebook, se ha convertido en una herramienta líder en la comunidad de deep learning. Es popular por su simplicidad, su flexibilidad y su grafo de cómputo dinámico, lo que lo convierte en uno de los favoritos tanto de investigadores como de desarrolladores. Con PyTorch puedes crear y entrenar redes neuronales complejas de forma eficiente, experimentar con nuevas arquitecturas y aprovechar la aceleración por GPU para computación de alto rendimiento. Este tutorial te presentará los conceptos básicos de PyTorch, con indicaciones paso a paso y ejemplos para ayudarte a dar tus primeros pasos en el mundo del deep learning.

## Tabla de contenidos

---

## ¿Qué es PyTorch?

PyTorch es una biblioteca de Python para cómputo numérico y deep learning, diseñada para ofrecer simplicidad y potencia a la vez. Permite a los desarrolladores:

- Construir redes neuronales dinámicas con facilidad, gracias a su grafo de cómputo dinámico que se adapta en tiempo real durante la ejecución y ofrece mayor flexibilidad.
- Realizar cálculos con tensores similares a los de NumPy, pero con soporte adicional para aceleración por GPU, lo que permite manejar de forma eficiente datos a gran escala y modelos complejos.
- Utilizar la aceleración por GPU para cómputo de alto rendimiento, lo que lo hace ideal para entrenar modelos de deep learning con grandes conjuntos de datos.
- Depurar y experimentar con grafos de cómputo dinámicos, lo que simplifica el proceso de prototipado y prueba de nuevas arquitecturas de modelos.
- Integrarse sin problemas con el ecosistema de PyTorch, que incluye bibliotecas especializadas como TorchVision, TorchText y TorchAudio, orientadas a diversas tareas de machine learning.

---

### Conceptos clave de PyTorch

1. **Tensores**
   Los tensores son los bloques de construcción de PyTorch, similares a los arreglos de NumPy. Pueden almacenar datos multidimensionales y ejecutarse en GPU para acelerar los cálculos. Este es un ejemplo de cómo crear un tensor:

   ```python
   import torch

   # Creating a tensor
   x = torch.tensor([1.0, 2.0, 3.0])
   print(x)
   ```

2. **Autograd**
   PyTorch ofrece diferenciación automática a través de su módulo `autograd`. Esto es fundamental para entrenar redes neuronales, ya que calcula los gradientes para la optimización. Ejemplo:

   ```python
   # Enable gradient tracking
   x = torch.tensor(2.0, requires_grad=True)
   y = x ** 2

   # Compute the gradient
   y.backward()
   print(x.grad)  # Output: 4.0
   ```

3. **Gradientes y retropropagación**
   Los gradientes son esenciales para entrenar redes neuronales. Representan cuánto afecta a la salida un cambio en cada parámetro de entrada. El módulo autograd de PyTorch calcula los gradientes automáticamente durante la retropropagación:

   - El atributo `requires_grad` habilita el cálculo de gradientes para un tensor.
   - La función `backward()` calcula los gradientes de todos los tensores con `requires_grad=True`.
   - Los gradientes se almacenan en el atributo `.grad` de cada tensor.

   Ejemplo:

   ```python
   # Example of gradient computation
   w = torch.tensor(3.0, requires_grad=True)
   b = torch.tensor(2.0, requires_grad=True)

   # Define a simple function
   z = w * b + b

   # Compute gradients
   z.backward()

   print(w.grad)  # Gradient of z with respect to w
   print(b.grad)  # Gradient of z with respect to b
   ```

   Los gradientes son cruciales para algoritmos de optimización como el descenso de gradiente estocástico (SGD), que actualizan los parámetros del modelo a partir de los gradientes calculados.

4. **Grafos de cómputo dinámicos**
   A diferencia de otros frameworks, PyTorch usa grafos de cómputo dinámicos, es decir, el grafo se construye sobre la marcha durante la pasada hacia adelante. Esto facilita la depuración y aporta flexibilidad al crear modelos.

5. **Construir redes neuronales**
   El módulo `torch.nn` de PyTorch ayuda a crear y entrenar redes neuronales. Ejemplo:

   ```python
   import torch.nn as nn

   class SimpleModel(nn.Module):
       def __init__(self):
           super(SimpleModel, self).__init__()
           self.fc = nn.Linear(2, 1)  # A simple fully connected layer

       def forward(self, x):
           return self.fc(x)

   model = SimpleModel()
   print(model)
   ```

6. **Optimización**
   PyTorch ofrece algoritmos de optimización en `torch.optim` para minimizar la función de pérdida. Ejemplo:

   ```python
   import torch.optim as optim

   optimizer = optim.SGD(model.parameters(), lr=0.01)

   # One training step on a dummy batch for the SimpleModel above
   x = torch.randn(4, 2)
   target = torch.randn(4, 1)
   loss = nn.functional.mse_loss(model(x), target)

   optimizer.zero_grad()  # Clear gradients
   loss.backward()        # Backpropagation
   optimizer.step()       # Update weights
   ```

7. **Carga de datos**
   PyTorch simplifica el manejo de datos mediante `torch.utils.data`. Esto es especialmente útil para cargar conjuntos de datos de forma eficiente:

   ```python
   from torch.utils.data import DataLoader, TensorDataset

   # Example data
   inputs = torch.tensor([[1, 2], [3, 4], [5, 6]], dtype=torch.float32)
   targets = torch.tensor([1, 0, 1], dtype=torch.float32)

   dataset = TensorDataset(inputs, targets)
   loader = DataLoader(dataset, batch_size=2, shuffle=True)

   for batch in loader:
       print(batch)
   ```

8. **Soporte para CUDA**
   PyTorch se integra sin problemas con las GPU mediante CUDA. Al mover tensores y modelos a una GPU, puedes acelerar considerablemente los cálculos. Ejemplo:

   ```python
   # Check for GPU availability
   device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

   # Create a tensor on GPU
   x = torch.tensor([1.0, 2.0, 3.0], device=device)
   print(x)
   ```

9. **Guardar y cargar modelos**
   PyTorch permite guardar y cargar modelos fácilmente, lo que te permite reanudar el entrenamiento o desplegar modelos de forma eficiente. Ejemplo:

   ```python
   # Save the model
   torch.save(model.state_dict(), 'model.pth')

   # Load the model
   model.load_state_dict(torch.load('model.pth'))
   model.eval()
   ```

10. **Conjuntos de datos personalizados**
    Para tener más flexibilidad, puedes crear conjuntos de datos personalizados heredando de `torch.utils.data.Dataset`. Ejemplo:

    ```python
    from torch.utils.data import Dataset

    class CustomDataset(Dataset):
        def __init__(self, data, labels):
            self.data = data
            self.labels = labels

        def __len__(self):
            return len(self.data)

        def __getitem__(self, idx):
            return self.data[idx], self.labels[idx]

    data = torch.tensor([[1, 2], [3, 4], [5, 6]])
    labels = torch.tensor([1, 0, 1])
    dataset = CustomDataset(data, labels)
    ```

### Un ejemplo sencillo: regresión lineal

Usemos PyTorch para crear un modelo de regresión lineal simple:

```python
import torch
import torch.nn as nn
import torch.optim as optim

# Data
x_train = torch.tensor([[1.0], [2.0], [3.0], [4.0]])
y_train = torch.tensor([[2.0], [4.0], [6.0], [8.0]])

# Model
model = nn.Linear(1, 1)

# Loss and Optimizer
criterion = nn.MSELoss()
optimizer = optim.SGD(model.parameters(), lr=0.01)

# Training loop
for epoch in range(100):
    # Forward pass
    outputs = model(x_train)
    loss = criterion(outputs, y_train)

    # Backward pass and optimization
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()

    if (epoch + 1) % 10 == 0:
        print(f'Epoch [{epoch+1}/100], Loss: {loss.item():.4f}')

# Test
with torch.no_grad():
    test_input = torch.tensor([[5.0]])
    print(f'Prediction for input 5: {model(test_input).item():.4f}')
```

El código anterior muestra los pasos principales para implementar y entrenar un modelo de regresión lineal con PyTorch. Primero, definimos el conjunto de datos como tensores, especificando las relaciones entre entradas y salidas. El modelo, construido con `nn.Linear` de PyTorch, representa una función lineal simple con una entrada y una salida. Utilizamos la función de pérdida de error cuadrático medio (MSE) y el optimizador de descenso de gradiente estocástico (SGD) para minimizar iterativamente el error de predicción.

Cada época del bucle de entrenamiento incluye una pasada hacia adelante para calcular las predicciones, una pasada hacia atrás para calcular los gradientes y un paso de optimización para actualizar los parámetros del modelo. Por último, el modelo entrenado se prueba con una nueva entrada para verificar su capacidad predictiva.

---

### Reflexiones finales

Este tutorial cubre los aspectos fundamentales de PyTorch. A medida que avances, profundizarás en temas más avanzados como las redes neuronales convolucionales, las redes neuronales recurrentes y más. Estos temas te permitirán manejar datos complejos como imágenes, secuencias y series temporales, e implementar modelos de vanguardia para diversas tareas. Además, puedes explorar el ecosistema de PyTorch, que incluye bibliotecas como TorchVision para visión por computadora, TorchText para procesamiento de lenguaje natural y TorchAudio para procesamiento de audio. Por ahora, practica creando modelos simples y experimentando con distintos módulos de PyTorch para construir una base sólida y familiarizarte con sus grafos de cómputo dinámicos, sus operaciones eficientes con tensores y sus herramientas de depuración.
