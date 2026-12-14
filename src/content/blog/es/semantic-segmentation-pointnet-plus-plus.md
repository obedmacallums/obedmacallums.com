---
author: Obed Macallums
pubDatetime: 2026-06-28T12:30:00Z
title: "Segmentación semántica de nubes de puntos con PointNet++"
featured: false
draft: false
tags:
  - python
  - pytorch
  - deep-learning
  - point-cloud
  - pointnet
  - semantic-segmentation
  - lidar
  - 3d
description: "Una guía práctica de segmentación semántica de nubes de puntos 3D con PointNet++. Aprende por qué las nubes de puntos son difíciles para las redes neuronales, cómo PointNet++ construye una representación jerárquica de características mediante muestreo y agrupamiento, y cómo implementar sus bloques clave en PyTorch, con un ejemplo completo sobre el dataset de interiores S3DIS."
translationOf: "semantic-segmentation-pointnet-plus-plus"
sourceHash: "d365fe1b428e28bbe57823baae90084bcf9f63878905a6d7550d216478921e40"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Las nubes de puntos están en todas partes en la visión por computadora 3D, desde escaneos LiDAR de ciudades hasta reconstrucciones de interiores y percepción robótica. Pero a diferencia de las imágenes, las nubes de puntos son **desordenadas, irregulares y dispersas**, lo que las hace poco adecuadas para las redes convolucionales estándar. **PointNet++** es una arquitectura emblemática que aprende directamente sobre los puntos en bruto y sigue siendo una línea base sólida e intuitiva para la **segmentación semántica**, la tarea de asignar una etiqueta de clase a cada punto. En esta guía exploramos por qué las nubes de puntos son un desafío, cómo PointNet++ resuelve el problema de forma jerárquica y cómo implementar sus bloques fundamentales en PyTorch.

## Tabla de contenidos

## Por qué las nubes de puntos son difíciles

Una nube de puntos es simplemente un conjunto de puntos, cada uno con coordenadas `(x, y, z)` y, opcionalmente, características adicionales como color o intensidad. Tres propiedades las hacen difíciles para las redes neuronales:

- **Desordenadas**: una nube de puntos con `N` puntos tiene `N!` ordenamientos válidos. La salida de la red debe ser **invariante a permutaciones**, es decir, dar el mismo resultado sin importar cómo se listen los puntos.
- **Densidad irregular y no uniforme**: los puntos no están sobre una cuadrícula. Algunas regiones son densas y otras dispersas, así que no existe un vecindario fijo como la ventana de 3x3 de un píxel.
- **Geometría continua**: la estructura significativa reside en las relaciones espaciales entre puntos cercanos, no en ningún orden de índices.

Los métodos basados en vóxeles resuelven esto cuantizando el espacio en una cuadrícula 3D para poder aplicar convoluciones 3D, pero desperdician memoria en el espacio vacío y pierden detalle fino. Los métodos basados en proyección renderizan la nube en imágenes 2D, pero descartan la verdadera estructura 3D. **PointNet** y **PointNet++**, en cambio, operan directamente sobre los puntos en bruto.

## De PointNet a PointNet++

### La idea de PointNet

PointNet logra la invariancia a permutaciones con un truco elegante. Cada punto pasa de forma independiente por un **perceptrón multicapa (MLP)** compartido para producir un vector de características por punto. Luego, una **función simétrica**, un max-pooling global, agrega todas las características de los puntos en un único descriptor global:

```text
global_feature = MAX( MLP(p_1), MLP(p_2), ..., MLP(p_N) )
```

Como `max` es simétrica, reordenar los puntos no cambia el resultado. Esto funciona bien para clasificar objetos completos, pero tiene una debilidad clave: captura solo una representación **global** y no el detalle geométrico **local**. No existe la noción de vecindarios locales, así que se pierde la estructura de grano fino.

### La mejora de PointNet++

PointNet++ corrige esto aplicando PointNet de forma **jerárquica y local**, de manera muy similar a como una CNN construye características sobre campos receptivos cada vez más amplios. La idea central es el módulo de **Set Abstraction (SA)**, que agrupa progresivamente los puntos en regiones locales, resume cada región con un mini-PointNet y produce un conjunto más pequeño de puntos con características más ricas.

Una capa de Set Abstraction tiene tres pasos:

1. **Muestreo**: selecciona un subconjunto de puntos como centroides de región usando **Farthest Point Sampling (FPS)**, que distribuye los centroides de manera uniforme por la nube.
2. **Agrupamiento**: para cada centroide, reúne a sus vecinos con una **ball query** (todos los puntos dentro de un radio) para formar parches locales.
3. **Codificación PointNet**: aplica un MLP compartido más max-pooling a cada parche local, produciendo un vector de características por centroide.

Apilar varias capas SA construye una jerarquía multiescala: las primeras capas capturan detalle local fino y las más profundas capturan un contexto más amplio.

## Arquitectura para segmentación semántica

La clasificación solo necesita el codificador (las capas SA) seguido de un descriptor global. La **segmentación semántica** es distinta: necesitamos una etiqueta para **cada punto original**, así que debemos propagar las características aprendidas de vuelta a la resolución completa.

PointNet++ usa un diseño **codificador-decodificador**, similar en espíritu a U-Net:

- **Codificador**: una pila de capas de Set Abstraction que reducen progresivamente la nube mientras enriquecen las características.
- **Decodificador**: una pila de capas de **Feature Propagation (FP)** que vuelven a llevar las características a los puntos originales mediante interpolación ponderada por distancia, con **conexiones de salto** (skip connections) desde el nivel correspondiente del codificador.

Las características finales por punto pasan por un pequeño MLP y un softmax para producir probabilidades de clase para cada punto.

## Implementación de los bloques fundamentales en PyTorch

A continuación implementamos las operaciones esenciales. Son versiones de referencia simplificadas, escritas para priorizar la claridad más que el máximo rendimiento; el código de producción suele usar kernels CUDA optimizados.

### Farthest Point Sampling

FPS elige iterativamente el punto más alejado del conjunto ya seleccionado, garantizando una cobertura uniforme de la nube.

```python
import torch

def farthest_point_sample(xyz, n_samples):
    """
    xyz: (B, N, 3) coordenadas de entrada
    returns: (B, n_samples) índices de los puntos muestreados
    """
    B, N, _ = xyz.shape
    device = xyz.device

    centroids = torch.zeros(B, n_samples, dtype=torch.long, device=device)
    distance = torch.full((B, N), 1e10, device=device)
    farthest = torch.randint(0, N, (B,), dtype=torch.long, device=device)
    batch_idx = torch.arange(B, dtype=torch.long, device=device)

    for i in range(n_samples):
        centroids[:, i] = farthest
        centroid = xyz[batch_idx, farthest, :].view(B, 1, 3)
        dist = torch.sum((xyz - centroid) ** 2, dim=-1)
        distance = torch.minimum(distance, dist)
        farthest = torch.max(distance, dim=-1)[1]

    return centroids
```

### Agrupamiento con ball query

Para cada centroide, reúne hasta `n_sample` vecinos dentro de `radius`.

```python
def ball_query(radius, n_sample, xyz, new_xyz):
    """
    xyz:     (B, N, 3) todos los puntos
    new_xyz: (B, S, 3) centroides
    returns: (B, S, n_sample) índices de los vecinos
    """
    B, N, _ = xyz.shape
    S = new_xyz.shape[1]
    device = xyz.device

    # Distancia al cuadrado entre cada centroide y cada punto
    dist = torch.cdist(new_xyz, xyz) ** 2  # (B, S, N)

    group_idx = torch.arange(N, device=device).view(1, 1, N).repeat(B, S, 1)
    group_idx[dist > radius ** 2] = N  # marcar los puntos fuera de rango

    group_idx = group_idx.sort(dim=-1)[0][:, :, :n_sample]

    # Reemplazar las entradas inválidas (== N) con el vecino válido más cercano
    first = group_idx[:, :, 0:1].repeat(1, 1, n_sample)
    mask = group_idx == N
    group_idx[mask] = first[mask]

    return group_idx
```

### El módulo Set Abstraction

Este módulo une el muestreo, el agrupamiento y el MLP compartido.

```python
import torch.nn as nn
import torch.nn.functional as F

def index_points(points, idx):
    """Reúne puntos por índice. points: (B, N, C), idx: (B, S, K) o (B, S)."""
    B = points.shape[0]
    view_shape = [B] + [1] * (idx.dim() - 1)
    batch_idx = torch.arange(B, device=points.device).view(view_shape)
    batch_idx = batch_idx.expand(idx.shape)
    return points[batch_idx, idx, :]

class SetAbstraction(nn.Module):
    def __init__(self, n_points, radius, n_sample, in_channel, mlp):
        super().__init__()
        self.n_points = n_points
        self.radius = radius
        self.n_sample = n_sample

        layers = []
        last_channel = in_channel + 3  # +3 por el xyz relativo
        for out_channel in mlp:
            layers.append(nn.Conv2d(last_channel, out_channel, 1))
            layers.append(nn.BatchNorm2d(out_channel))
            layers.append(nn.ReLU())
            last_channel = out_channel
        self.mlp = nn.Sequential(*layers)

    def forward(self, xyz, features):
        """
        xyz:      (B, N, 3)
        features: (B, N, C) o None
        returns:  new_xyz (B, S, 3), new_features (B, S, mlp[-1])
        """
        idx = farthest_point_sample(xyz, self.n_points)
        new_xyz = index_points(xyz, idx)                     # (B, S, 3)

        group_idx = ball_query(self.radius, self.n_sample, xyz, new_xyz)
        grouped_xyz = index_points(xyz, group_idx)           # (B, S, K, 3)
        grouped_xyz -= new_xyz.unsqueeze(2)                  # coordenadas relativas

        if features is not None:
            grouped_feat = index_points(features, group_idx)
            grouped = torch.cat([grouped_xyz, grouped_feat], dim=-1)
        else:
            grouped = grouped_xyz

        # (B, C, K, S) para Conv2d, luego max sobre la dimensión de vecinos
        grouped = grouped.permute(0, 3, 2, 1)
        new_features = self.mlp(grouped)
        new_features = torch.max(new_features, dim=2)[0]     # (B, mlp[-1], S)
        new_features = new_features.permute(0, 2, 1)         # (B, S, mlp[-1])

        return new_xyz, new_features
```

### Feature Propagation (decodificador)

El decodificador lleva las características de vuelta a conjuntos de puntos más densos mediante interpolación ponderada por el inverso de la distancia a partir de los tres vecinos más cercanos y luego concatena las características de salto.

```python
class FeaturePropagation(nn.Module):
    def __init__(self, in_channel, mlp):
        super().__init__()
        layers = []
        last_channel = in_channel
        for out_channel in mlp:
            layers.append(nn.Conv1d(last_channel, out_channel, 1))
            layers.append(nn.BatchNorm1d(out_channel))
            layers.append(nn.ReLU())
            last_channel = out_channel
        self.mlp = nn.Sequential(*layers)

    def forward(self, xyz1, xyz2, feat1, feat2):
        """
        xyz1: (B, N, 3) puntos densos a los que se interpola
        xyz2: (B, S, 3) puntos dispersos con características
        feat1: (B, N, C1) características de salto del codificador (o None)
        feat2: (B, S, C2) características a propagar
        """
        dist = torch.cdist(xyz1, xyz2)                       # (B, N, S)
        dist, idx = dist.sort(dim=-1)
        dist, idx = dist[:, :, :3], idx[:, :, :3]            # 3 más cercanos

        weight = 1.0 / (dist + 1e-8)
        weight = weight / weight.sum(dim=-1, keepdim=True)   # (B, N, 3)

        interp = torch.sum(
            index_points(feat2, idx) * weight.unsqueeze(-1), dim=2
        )                                                    # (B, N, C2)

        if feat1 is not None:
            new_feat = torch.cat([feat1, interp], dim=-1)
        else:
            new_feat = interp

        new_feat = new_feat.permute(0, 2, 1)                 # (B, C, N)
        new_feat = self.mlp(new_feat)
        return new_feat.permute(0, 2, 1)                     # (B, N, mlp[-1])
```

## Un modelo de segmentación y el ciclo de entrenamiento

Armamos un codificador-decodificador compacto para el dataset **S3DIS** (Stanford 3D Indoor Spaces), que etiqueta puntos de interiores en 13 clases como piso, pared, silla, mesa y puerta.

```python
class PointNet2Seg(nn.Module):
    def __init__(self, num_classes=13):
        super().__init__()
        # Codificador
        self.sa1 = SetAbstraction(1024, 0.1, 32, in_channel=6, mlp=[32, 32, 64])
        self.sa2 = SetAbstraction(256, 0.2, 32, in_channel=64, mlp=[64, 64, 128])
        self.sa3 = SetAbstraction(64, 0.4, 32, in_channel=128, mlp=[128, 128, 256])
        # Decodificador
        self.fp3 = FeaturePropagation(256 + 128, [256, 128])
        self.fp2 = FeaturePropagation(128 + 64, [128, 64])
        self.fp1 = FeaturePropagation(64, [64, 64])
        # Cabeza
        self.head = nn.Sequential(
            nn.Conv1d(64, 64, 1), nn.BatchNorm1d(64), nn.ReLU(),
            nn.Dropout(0.5),
            nn.Conv1d(64, num_classes, 1),
        )

    def forward(self, xyz, features):
        l1_xyz, l1_feat = self.sa1(xyz, features)
        l2_xyz, l2_feat = self.sa2(l1_xyz, l1_feat)
        l3_xyz, l3_feat = self.sa3(l2_xyz, l2_feat)

        l2_feat = self.fp3(l2_xyz, l3_xyz, l2_feat, l3_feat)
        l1_feat = self.fp2(l1_xyz, l2_xyz, l1_feat, l2_feat)
        l0_feat = self.fp1(xyz, l1_xyz, None, l1_feat)

        logits = self.head(l0_feat.permute(0, 2, 1))         # (B, C, N)
        return logits.permute(0, 2, 1)                       # (B, N, C)
```

Los puntos de S3DIS suelen llevar `(x, y, z, r, g, b)`, así que `features` contiene el RGB más las coordenadas normalizadas (6 canales aquí). Un ciclo de entrenamiento estándar usa entropía cruzada por punto:

```python
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset

device = "cuda" if torch.cuda.is_available() else "cpu"

# Datos aleatorios de reemplazo para que el ciclo funcione tal cual: cámbialos por tus
# bloques de S3DIS de xyz (B, N, 3), features (B, N, 6) y labels (B, N)
num_blocks, num_points = 16, 4096
train_set = TensorDataset(
    torch.rand(num_blocks, num_points, 3),
    torch.rand(num_blocks, num_points, 6),
    torch.randint(0, 13, (num_blocks, num_points)),
)
train_loader = DataLoader(train_set, batch_size=8, shuffle=True)
num_epochs = 50

model = PointNet2Seg(num_classes=13).to(device)
optimizer = optim.Adam(model.parameters(), lr=1e-3, weight_decay=1e-4)
criterion = nn.CrossEntropyLoss()

for epoch in range(num_epochs):
    model.train()
    for xyz, feats, labels in train_loader:        # labels: (B, N)
        xyz, feats, labels = xyz.to(device), feats.to(device), labels.to(device)

        logits = model(xyz, feats)                  # (B, N, C)
        loss = criterion(logits.reshape(-1, 13), labels.reshape(-1))

        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
```

> Consejo: las escenas de S3DIS son grandes, así que la práctica estándar es dividir las habitaciones en bloques superpuestos (por ejemplo, columnas de 1m x 1m) y muestrear aleatoriamente un número fijo de puntos (como 4096) por bloque durante el entrenamiento.

## Evaluación de la calidad de la segmentación

La métrica estándar para la segmentación semántica es la **mean Intersection over Union (mIoU)**, promediada entre las clases. Para cada clase:

```text
IoU = TP / (TP + FP + FN)
```

Donde TP, FP y FN son los verdaderos positivos, falsos positivos y falsos negativos contados sobre todos los puntos. Promediar la IoU entre las 13 clases da la mIoU, que maneja el desbalance de clases mucho mejor que la exactitud cruda por punto, ya que de lo contrario las clases comunes como el piso y el techo dominarían.

```python
def compute_iou(preds, labels, num_classes):
    ious = []
    preds = preds.reshape(-1)
    labels = labels.reshape(-1)
    for c in range(num_classes):
        pred_c = preds == c
        label_c = labels == c
        intersection = (pred_c & label_c).sum().item()
        union = (pred_c | label_c).sum().item()
        if union > 0:
            ious.append(intersection / union)
    return sum(ious) / len(ious) if ious else 0.0
```

## Consejos prácticos y limitaciones

- **Normaliza las coordenadas** por bloque (centrado y escalado) para que la red vea rangos consistentes.
- **El aumento de datos** ayuda mucho: rotación aleatoria alrededor del eje vertical, jitter y escalado aleatorio.
- **Desbalance de clases**: considera usar entropía cruzada ponderada cuando las clases poco frecuentes (como clutter o board) tengan bajo rendimiento.
- **Rendimiento**: el código de referencia de FPS y ball query anterior es `O(N^2)` y está bien para enseñar, pero usa bibliotecas optimizadas para cargas de trabajo reales.
- **Más allá de PointNet++**: arquitecturas más recientes como **KPConv**, **Point Transformer** y redes de convolución dispersa como **MinkowskiNet** elevan aún más la precisión, pero PointNet++ sigue siendo el punto de entrada más claro para entender el aprendizaje basado en puntos.

## Conclusión

PointNet++ extiende con elegancia la idea de invariancia a permutaciones de PointNet hacia un aprendiz de características jerárquico, de lo local a lo global, que trabaja directamente sobre nubes de puntos en bruto. Para la **segmentación semántica**, su diseño codificador-decodificador con Set Abstraction y Feature Propagation produce una etiqueta para cada punto respetando la naturaleza irregular y desordenada de los datos 3D. Al implementar desde cero el muestreo, el agrupamiento y la propagación en PyTorch, obtienes una intuición que se transfiere a prácticamente todas las arquitecturas modernas basadas en puntos. Ya sea que estés analizando escenas de interiores con S3DIS, clasificando barridos LiDAR o construyendo sistemas de percepción robótica, PointNet++ es una base esencial y accesible para el deep learning sobre nubes de puntos 3D.
