---
author: Obed Macallums
pubDatetime: 2024-04-27T10:22:00Z
modDatetime: 2024-04-27T10:00:00Z
title: "Primeiros passos com PyTorch"
featured: false
draft: false
tags:
  - pytorch
  - machine-learning
  - deep-learning
  - python
description: "Um guia completo para começar a usar o PyTorch em projetos de machine learning e deep learning."
translationOf: "getting-started-with-pytorch"
sourceHash: "4e8b303dc4bce48649e3368f2c8ded44c3c47ca710241245d42010d0d62ef309"
translatedAt: "2026-12-15T06:45:59.426Z"
---

### Guia completo de PyTorch

O PyTorch é um framework open source de machine learning amplamente usado em aplicações de deep learning. Desenvolvido pelo laboratório de pesquisa em IA do Facebook, ele se tornou uma ferramenta de referência na comunidade de deep learning. É popular pela simplicidade, flexibilidade e pelo grafo computacional dinâmico, o que o torna um favorito tanto de pesquisadores quanto de desenvolvedores. Com o PyTorch, você pode criar e treinar redes neurais complexas com eficiência, experimentar novas arquiteturas e aproveitar a aceleração por GPU para computação de alto desempenho. Este tutorial vai apresentar os conceitos básicos do PyTorch, com orientações passo a passo e exemplos para ajudar você a dar os primeiros passos no mundo do deep learning.

## Índice

---

## O que é o PyTorch?

O PyTorch é uma biblioteca baseada em Python para computação numérica e deep learning, projetada para oferecer simplicidade e poder ao mesmo tempo. Ele permite que os desenvolvedores:

- Construam redes neurais dinâmicas com facilidade, graças ao grafo computacional dinâmico que se adapta em tempo real durante a execução, oferecendo mais flexibilidade.
- Realizem cálculos com tensores de forma semelhante ao NumPy, mas com suporte adicional à aceleração por GPU, o que permite lidar com eficiência com dados em grande escala e modelos complexos.
- Usem aceleração por GPU para computação de alto desempenho, o que o torna ideal para treinar modelos de deep learning em grandes conjuntos de dados.
- Depurem e experimentem com grafos computacionais dinâmicos, simplificando a prototipagem e o teste de novas arquiteturas de modelos.
- Se integrem perfeitamente ao ecossistema do PyTorch, que inclui bibliotecas especializadas como TorchVision, TorchText e TorchAudio, voltadas para diversas tarefas de machine learning.

---

### Conceitos-chave do PyTorch

1. **Tensores**
   Os tensores são os blocos de construção do PyTorch, semelhantes aos arrays do NumPy. Eles podem armazenar dados multidimensionais e rodar em GPUs para cálculos mais rápidos. Veja um exemplo de criação de um tensor:

   ```python
   import torch

   # Creating a tensor
   x = torch.tensor([1.0, 2.0, 3.0])
   print(x)
   ```

2. **Autograd**
   O PyTorch oferece diferenciação automática por meio do módulo `autograd`. Isso é crucial para treinar redes neurais, pois calcula os gradientes usados na otimização. Exemplo:

   ```python
   # Enable gradient tracking
   x = torch.tensor(2.0, requires_grad=True)
   y = x ** 2

   # Compute the gradient
   y.backward()
   print(x.grad)  # Output: 4.0
   ```

3. **Gradientes e backpropagation**
   Os gradientes são essenciais no treinamento de redes neurais. Eles representam o quanto uma mudança em cada parâmetro de entrada afeta a saída. O módulo autograd do PyTorch calcula os gradientes automaticamente durante a backpropagation:

   - O atributo `requires_grad` habilita o cálculo de gradientes para um tensor.
   - A função `backward()` calcula os gradientes de todos os tensores com `requires_grad=True`.
   - Os gradientes são armazenados no atributo `.grad` de cada tensor.

   Exemplo:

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

   Os gradientes são cruciais para algoritmos de otimização como o gradiente descendente estocástico (SGD), que atualiza os parâmetros do modelo com base nos gradientes calculados.

4. **Grafos computacionais dinâmicos**
   Diferentemente de outros frameworks, o PyTorch usa grafos computacionais dinâmicos, ou seja, o grafo é construído em tempo real durante o forward pass. Isso facilita a depuração e oferece flexibilidade na criação de modelos.

5. **Construindo redes neurais**
   O módulo `torch.nn` do PyTorch ajuda a criar e treinar redes neurais. Exemplo:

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

6. **Otimização**
   O PyTorch oferece algoritmos de otimização em `torch.optim` para minimizar a função de perda. Exemplo:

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

7. **Carregamento de dados**
   O PyTorch simplifica o tratamento de dados com `torch.utils.data`. Isso é especialmente útil para carregar datasets com eficiência:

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

8. **Suporte a CUDA**
   O PyTorch oferece integração perfeita com GPUs usando CUDA. Ao mover tensores e modelos para uma GPU, você pode acelerar significativamente os cálculos. Exemplo:

   ```python
   # Check for GPU availability
   device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

   # Create a tensor on GPU
   x = torch.tensor([1.0, 2.0, 3.0], device=device)
   print(x)
   ```

9. **Salvando e carregando modelos**
   O PyTorch permite salvar e carregar modelos com facilidade, para que você possa retomar o treinamento ou fazer o deploy dos modelos com eficiência. Exemplo:

   ```python
   # Save the model
   torch.save(model.state_dict(), 'model.pth')

   # Load the model
   model.load_state_dict(torch.load('model.pth'))
   model.eval()
   ```

10. **Datasets personalizados**
    Para ter mais flexibilidade, você pode criar datasets personalizados criando uma subclasse de `torch.utils.data.Dataset`. Exemplo:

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

### Um exemplo simples: regressão linear

Vamos usar o PyTorch para criar um modelo simples de regressão linear:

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

O código acima demonstra os passos principais para implementar e treinar um modelo de regressão linear com PyTorch. Primeiro, definimos o dataset como tensores, especificando as relações entre entradas e saídas. O modelo, construído com o `nn.Linear` do PyTorch, representa uma função linear simples com uma entrada e uma saída. Usamos a função de perda de erro quadrático médio (MSE) e o otimizador de gradiente descendente estocástico (SGD) para minimizar iterativamente o erro de predição.

Cada época do loop de treinamento envolve um forward pass para calcular as predições, um backward pass para calcular os gradientes e um passo de otimização para atualizar os parâmetros do modelo. Por fim, o modelo treinado é testado com uma nova entrada para verificar sua capacidade de predição.

---

### Considerações finais

Este tutorial aborda os aspectos fundamentais do PyTorch. À medida que avançar, você vai se aprofundar em temas mais avançados, como redes neurais convolucionais, redes neurais recorrentes e muito mais. Esses temas vão permitir que você lide com dados complexos, como imagens, sequências e séries temporais, e implemente modelos de ponta para diversas tarefas. Além disso, você pode explorar o ecossistema do PyTorch, incluindo bibliotecas como TorchVision para visão computacional, TorchText para processamento de linguagem natural e TorchAudio para processamento de áudio. Por enquanto, pratique criando modelos simples e experimentando diferentes módulos do PyTorch para construir uma base sólida e se familiarizar com seus grafos computacionais dinâmicos, operações eficientes com tensores e ferramentas de depuração.
