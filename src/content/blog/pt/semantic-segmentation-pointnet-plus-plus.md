---
author: Obed Macallums
pubDatetime: 2026-06-28T12:30:00Z
title: "Segmentação semântica de nuvens de pontos com PointNet++"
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
description: "Um guia prático de segmentação semântica de nuvens de pontos 3D com PointNet++. Entenda por que nuvens de pontos são difíceis para redes neurais, como o PointNet++ constrói uma representação hierárquica de features com amostragem e agrupamento, e como implementar os principais blocos em PyTorch, com um exemplo completo no dataset indoor S3DIS."
translationOf: "semantic-segmentation-pointnet-plus-plus"
sourceHash: "d365fe1b428e28bbe57823baae90084bcf9f63878905a6d7550d216478921e40"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Nuvens de pontos estão por toda parte na visão computacional 3D, de varreduras LiDAR de cidades a reconstruções de ambientes internos e percepção robótica. Mas, ao contrário das imagens, as nuvens de pontos são **desordenadas, irregulares e esparsas**, o que as torna pouco adequadas para redes convolucionais padrão. O **PointNet++** é uma arquitetura marcante que aprende diretamente sobre os pontos brutos e continua sendo um baseline forte e intuitivo para **segmentação semântica**, a tarefa de atribuir um rótulo de classe a cada ponto. Neste guia, vamos ver por que nuvens de pontos são desafiadoras, como o PointNet++ resolve o problema de forma hierárquica e como implementar seus blocos principais em PyTorch.

## Índice

## Por que nuvens de pontos são difíceis

Uma nuvem de pontos é simplesmente um conjunto de pontos, cada um com coordenadas `(x, y, z)` e, opcionalmente, features extras como cor ou intensidade. Três propriedades as tornam difíceis para redes neurais:

- **Desordenadas**: uma nuvem com `N` pontos tem `N!` ordenações válidas. A saída da rede precisa ser **invariante a permutações**, ou seja, gerar o mesmo resultado independentemente da ordem em que os pontos são listados.
- **Densidade irregular e não uniforme**: os pontos não estão em uma grade. Algumas regiões são densas, outras esparsas, então não existe uma vizinhança fixa como a janela 3x3 de um pixel.
- **Geometria contínua**: a estrutura relevante está nas relações espaciais entre pontos próximos, e não em alguma ordenação de índices.

Métodos baseados em voxels resolvem isso quantizando o espaço em uma grade 3D para que convoluções 3D possam ser aplicadas, mas desperdiçam memória com espaço vazio e perdem detalhes finos. Métodos baseados em projeção renderizam a nuvem em imagens 2D, mas descartam a verdadeira estrutura 3D. O **PointNet** e o **PointNet++**, por outro lado, operam diretamente sobre os pontos brutos.

## Do PointNet ao PointNet++

### A ideia do PointNet

O PointNet alcança a invariância a permutações com um truque elegante. Cada ponto passa de forma independente por um **perceptron multicamadas (MLP)** compartilhado, que produz um vetor de features por ponto. Em seguida, uma **função simétrica**, um max-pooling global, agrega todas as features dos pontos em um único descritor global:

```text
global_feature = MAX( MLP(p_1), MLP(p_2), ..., MLP(p_N) )
```

Como o `max` é simétrico, reordenar os pontos não altera o resultado. Isso funciona bem para classificar objetos inteiros, mas tem uma fraqueza importante: captura apenas uma representação **global**, e não detalhes geométricos **locais**. Não existe noção de vizinhança local, então a estrutura de granularidade fina se perde.

### A melhoria do PointNet++

O PointNet++ corrige isso aplicando o PointNet de forma **hierárquica e local**, de modo parecido com uma CNN que constrói features sobre campos receptivos cada vez maiores. A ideia central é o módulo de **Set Abstraction (SA)**, que agrupa progressivamente os pontos em regiões locais, resume cada região com um mini-PointNet e produz um conjunto menor de pontos com features mais ricas.

Uma camada de Set Abstraction tem três etapas:

1. **Amostragem**: seleciona um subconjunto de pontos como centroides das regiões usando **Farthest Point Sampling (FPS)**, que distribui os centroides de maneira uniforme pela nuvem.
2. **Agrupamento**: para cada centroide, reúne seus vizinhos com uma **ball query** (todos os pontos dentro de um raio) para formar patches locais.
3. **Codificação PointNet**: aplica um MLP compartilhado mais max-pooling a cada patch local, produzindo um vetor de features por centroide.

Empilhar várias camadas SA constrói uma hierarquia multiescala: as primeiras camadas capturam detalhes locais finos, e as mais profundas capturam um contexto mais amplo.

## Arquitetura para segmentação semântica

A classificação só precisa do encoder (as camadas SA) seguido de um descritor global. A **segmentação semântica** é diferente: precisamos de um rótulo para **cada ponto original**, então é necessário propagar as features aprendidas de volta à resolução completa.

O PointNet++ usa um design **encoder-decoder**, semelhante em espírito à U-Net:

- **Encoder**: uma pilha de camadas de Set Abstraction que reduzem progressivamente a nuvem enquanto enriquecem as features.
- **Decoder**: uma pilha de camadas de **Feature Propagation (FP)** que fazem o upsampling das features de volta aos pontos originais usando interpolação ponderada pela distância, com **skip connections** do nível correspondente do encoder.

As features finais de cada ponto passam por um pequeno MLP e um softmax para produzir as probabilidades de classe de cada ponto.

## Implementando os blocos principais em PyTorch

A seguir, implementamos as operações essenciais. São versões de referência simplificadas, escritas priorizando a clareza e não o desempenho máximo; código de produção normalmente usa kernels CUDA otimizados.

### Farthest Point Sampling

O FPS escolhe iterativamente o ponto mais distante do conjunto já selecionado, garantindo uma cobertura uniforme da nuvem.

```python
import torch

def farthest_point_sample(xyz, n_samples):
    """
    xyz: (B, N, 3) coordenadas de entrada
    returns: (B, n_samples) índices dos pontos amostrados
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

### Agrupamento com ball query

Para cada centroide, reunimos até `n_sample` vizinhos dentro de `radius`.

```python
def ball_query(radius, n_sample, xyz, new_xyz):
    """
    xyz:     (B, N, 3) todos os pontos
    new_xyz: (B, S, 3) centroides
    returns: (B, S, n_sample) índices dos vizinhos
    """
    B, N, _ = xyz.shape
    S = new_xyz.shape[1]
    device = xyz.device

    # Distância ao quadrado entre cada centroide e cada ponto
    dist = torch.cdist(new_xyz, xyz) ** 2  # (B, S, N)

    group_idx = torch.arange(N, device=device).view(1, 1, N).repeat(B, S, 1)
    group_idx[dist > radius ** 2] = N  # marca os pontos fora do raio

    group_idx = group_idx.sort(dim=-1)[0][:, :, :n_sample]

    # Substitui as entradas inválidas (== N) pelo vizinho válido mais próximo
    first = group_idx[:, :, 0:1].repeat(1, 1, n_sample)
    mask = group_idx == N
    group_idx[mask] = first[mask]

    return group_idx
```

### O módulo de Set Abstraction

Este módulo junta a amostragem, o agrupamento e o MLP compartilhado.

```python
import torch.nn as nn
import torch.nn.functional as F

def index_points(points, idx):
    """Coleta pontos por índice. points: (B, N, C), idx: (B, S, K) ou (B, S)."""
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
        last_channel = in_channel + 3  # +3 para o xyz relativo
        for out_channel in mlp:
            layers.append(nn.Conv2d(last_channel, out_channel, 1))
            layers.append(nn.BatchNorm2d(out_channel))
            layers.append(nn.ReLU())
            last_channel = out_channel
        self.mlp = nn.Sequential(*layers)

    def forward(self, xyz, features):
        """
        xyz:      (B, N, 3)
        features: (B, N, C) ou None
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

        # (B, C, K, S) para o Conv2d, depois o max sobre a dimensão dos vizinhos
        grouped = grouped.permute(0, 3, 2, 1)
        new_features = self.mlp(grouped)
        new_features = torch.max(new_features, dim=2)[0]     # (B, mlp[-1], S)
        new_features = new_features.permute(0, 2, 1)         # (B, S, mlp[-1])

        return new_xyz, new_features
```

### Feature Propagation (decoder)

O decoder faz o upsampling das features de volta para conjuntos de pontos mais densos usando interpolação ponderada pelo inverso da distância a partir dos três vizinhos mais próximos e, em seguida, concatena as features das skip connections.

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
        xyz1: (B, N, 3) pontos densos para os quais fazer o upsampling
        xyz2: (B, S, 3) pontos esparsos com features
        feat1: (B, N, C1) features de skip do encoder (ou None)
        feat2: (B, S, C2) features a propagar
        """
        dist = torch.cdist(xyz1, xyz2)                       # (B, N, S)
        dist, idx = dist.sort(dim=-1)
        dist, idx = dist[:, :, :3], idx[:, :, :3]            # 3 mais próximos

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

## Um modelo de segmentação e o loop de treinamento

Montamos um encoder-decoder compacto para o dataset **S3DIS** (Stanford 3D Indoor Spaces), que rotula pontos de ambientes internos em 13 classes, como piso, parede, cadeira, mesa e porta.

```python
class PointNet2Seg(nn.Module):
    def __init__(self, num_classes=13):
        super().__init__()
        # Encoder
        self.sa1 = SetAbstraction(1024, 0.1, 32, in_channel=6, mlp=[32, 32, 64])
        self.sa2 = SetAbstraction(256, 0.2, 32, in_channel=64, mlp=[64, 64, 128])
        self.sa3 = SetAbstraction(64, 0.4, 32, in_channel=128, mlp=[128, 128, 256])
        # Decoder
        self.fp3 = FeaturePropagation(256 + 128, [256, 128])
        self.fp2 = FeaturePropagation(128 + 64, [128, 64])
        self.fp1 = FeaturePropagation(64, [64, 64])
        # Cabeça de classificação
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

Os pontos do S3DIS normalmente trazem `(x, y, z, r, g, b)`, então `features` contém o RGB mais as coordenadas normalizadas (6 canais aqui). Um loop de treinamento padrão usa cross-entropy por ponto:

```python
import torch.optim as optim
from torch.utils.data import DataLoader, TensorDataset

device = "cuda" if torch.cuda.is_available() else "cpu"

# Dados aleatórios de exemplo para que o loop rode como está: substitua-os pelos
# seus blocos do S3DIS com xyz (B, N, 3), features (B, N, 6) e rótulos (B, N)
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

> Dica: as cenas do S3DIS são grandes, então a prática padrão é dividir as salas em blocos sobrepostos (por exemplo, colunas de 1m x 1m) e amostrar aleatoriamente um número fixo de pontos (como 4096) por bloco durante o treinamento.

## Avaliando a qualidade da segmentação

A métrica padrão para segmentação semântica é a **mean Intersection over Union (mIoU)**, a média entre as classes. Para cada classe:

```text
IoU = TP / (TP + FP + FN)
```

Onde TP, FP e FN são os verdadeiros positivos, falsos positivos e falsos negativos contados sobre todos os pontos. A média da IoU entre as 13 classes dá a mIoU, que lida com o desbalanceamento de classes muito melhor do que a acurácia bruta por ponto, já que classes comuns como piso e teto dominariam a métrica.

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

## Dicas práticas e limitações

- **Normalize as coordenadas** por bloco (centralizando e escalando) para que a rede veja intervalos consistentes.
- **Data augmentation** ajuda muito: rotação aleatória em torno do eixo vertical, jitter e escala aleatória.
- **Desbalanceamento de classes**: considere usar cross-entropy ponderada quando classes raras (como clutter ou board) tiverem desempenho ruim.
- **Desempenho**: o código de referência de FPS e ball query acima é `O(N^2)` e serve bem para fins didáticos, mas use bibliotecas otimizadas em cargas de trabalho reais.
- **Além do PointNet++**: arquiteturas mais recentes como **KPConv**, **Point Transformer** e redes de convolução esparsa como a **MinkowskiNet** alcançam acurácias maiores, mas o PointNet++ continua sendo o ponto de entrada mais claro para entender o aprendizado baseado em pontos.

## Conclusão

O PointNet++ estende de forma elegante a ideia de invariância a permutações do PointNet para um aprendiz de features hierárquico, do local ao global, que trabalha diretamente sobre nuvens de pontos brutas. Para **segmentação semântica**, seu design encoder-decoder com Set Abstraction e Feature Propagation produz um rótulo para cada ponto, respeitando a natureza irregular e desordenada dos dados 3D. Ao implementar amostragem, agrupamento e propagação do zero em PyTorch, você ganha uma intuição que se aplica a praticamente todas as arquiteturas modernas baseadas em pontos. Seja para interpretar cenas internas com o S3DIS, classificar varreduras LiDAR ou construir sistemas de percepção robótica, o PointNet++ é uma base essencial e acessível para deep learning em nuvens de pontos 3D.
