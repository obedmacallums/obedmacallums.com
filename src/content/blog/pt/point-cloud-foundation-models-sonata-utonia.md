---
author: Obed Macallums
pubDatetime: 2026-12-04T18:55:40Z
title: "Foundation Models para nuvens de pontos: fine-tuning do Sonata e do Utonia para segmentação"
featured: false
draft: false
tags:
  - point-cloud
  - deep-learning
  - pytorch
  - segmentation
  - lidar
description: "Aprenda a carregar encoders Point Transformer V3 pré-treinados do Sonata e do Utonia, extrair features por ponto de tiles LiDAR e fazer o fine-tuning deles para segmentação semântica em PyTorch, com linear probing, fine-tuning completo e uma comparação justa com um baseline PointNet++."
translationOf: "point-cloud-foundation-models-sonata-utonia"
sourceHash: "b8f592a2dfb0755dbc78bab5cb6e79bd95aae4307a582e000e58aaa71f37c6a8"
translatedAt: "2026-12-14T23:10:44.131Z"
---

No [post sobre PointNet++](/posts/semantic-segmentation-pointnet-plus-plus/) construímos uma rede de segmentação do zero e a treinamos de ponta a ponta. Essa ainda é a melhor forma de entender o aprendizado baseado em pontos, mas em 2026 ela já não é o melhor _ponto de partida_ para um projeto real. **Foundation models para nuvens de pontos** auto-supervisionados, como o **Sonata** (Meta, CVPR 2025) e o **Utonia** (Pointcept, ICML 2026), disponibilizam encoders **Point Transformer V3 (PTv3)** pré-treinados cujas features já são semanticamente significativas. Em vez de aprender geometria do zero, você acopla uma pequena head e faz o fine-tuning. Neste guia, carregamos os dois encoders, transformamos sua saída hierárquica em features por ponto, executamos um linear probe e um fine-tuning completo em um dataset LiDAR, e montamos uma comparação honesta com um baseline PointNet++.

## Índice

## Por que foundation models para nuvens de pontos

Rotular nuvens de pontos é caro. Anotar ponto a ponto um único quilômetro quadrado de LiDAR aéreo pode levar dias, e datasets indoor como ScanNet ou S3DIS levaram anos para serem montados. Modelos treinados do zero, como o PointNet++, precisam de muitos desses dados rotulados antes de generalizar.

Os foundation models mudam essa economia. Eles são pré-treinados com objetivos **auto-supervisionados** em grandes coleções de escaneamentos não rotulados, então aprendem estrutura geométrica e semântica genérica (planos, bordas, partes de objetos, "esta região parece vegetação") sem nenhum rótulo. Na tarefa final, você só precisa de rótulos suficientes para mapear essas features para as suas classes.

O artigo do Sonata ilustra o efeito com **linear probing**: congelar o encoder e treinar apenas uma única camada linear por cima. Em segmentação semântica no ScanNet, o Sonata reporta a acurácia do linear probe subindo de 21,8% para **72,5% de mIoU** e, com apenas 1% dos rótulos de treinamento do ScanNet, uma melhoria de 25,8% para 45,3% de mIoU. Esses são os números dos autores, não algo que reproduzimos aqui, mas eles explicam por que a área está deixando de treinar redes de pontos do zero.

## Sonata e Utonia em poucas palavras

Os dois projetos compartilham os mesmos blocos de construção:

- **Backbone**: Point Transformer V3, um transformer que serializa os pontos ao longo de curvas de preenchimento de espaço e aplica atenção dentro de patches. Nestas releases ele é **apenas encoder**; não há decoder.
- **Entrada**: um dict Python com arrays `coord`, `color` e `normal` de formato `(N, 3)`, mais um array opcional de rótulos `segment`.
- **Pré-processamento**: transforms no estilo Pointcept, sendo o mais importante o `GridSample`, que voxeliza a nuvem e retorna um índice `inverse` para mapear de volta aos pontos originais.
- **Saída**: uma estrutura hierárquica `Point`. Cada nível de pooling armazena um `pooling_parent` e um `pooling_inverse`, então você pode subir de volta até a resolução completa.

As diferenças que importam na prática:

| Aspecto              | Sonata                                       | Utonia                                                  |
| -------------------- | -------------------------------------------- | ------------------------------------------------------- |
| Artigo               | CVPR 2025                                    | ICML 2026                                               |
| Objetivo             | Features de pontos auto-supervisionadas confiáveis | Um encoder para todos os domínios de nuvens de pontos |
| Hugging Face         | `facebook/sonata`                            | `Pointcept/Utonia`                                      |
| Nomes dos modelos    | `sonata`                                     | `utonia`, `utonia_small`, `utonia_tiny`                 |
| Pacote Python        | `sonata`                                     | `utonia`                                                |
| Licença dos pesos    | CC-BY-NC 4.0                                 | CC-BY-NC 4.0                                            |

O Utonia é construído sobre o Sonata (e o Concerto) e é treinado explicitamente para funcionar com escaneamentos indoor, LiDAR outdoor, objetos e dados de manipulação robótica, o que o torna a escolha mais natural para LiDAR aéreo ou móvel. O código de ambos é Apache 2.0, mas os **pesos são não comerciais** por causa dos datasets usados no pré-treinamento. Verifique isso antes de construir um produto sobre eles.

## Instalação

Os dois repositórios oferecem um ambiente conda independente (CUDA 12.4, PyTorch 2.5.0) e um "package mode" para embutir o modelo no seu próprio código. Para um projeto de fine-tuning, o package mode é a escolha certa. Instale primeiro o PyTorch e o CUDA, depois as dependências esparsas e de atenção:

```bash
# Ajuste as versões de cu124 / torch para o seu ambiente
pip install spconv-cu124
pip install torch-scatter -f https://data.pyg.org/whl/torch-2.5.0+cu124.html
pip install git+https://github.com/Dao-AILab/flash-attention.git  # opcional
pip install huggingface_hub timm

# Instale os encoders como pacotes
git clone https://github.com/facebookresearch/sonata.git
cd sonata && python setup.py install && cd ..

git clone https://github.com/pointcept/utonia.git
cd utonia && python setup.py install && cd ..

# Utilitários para este tutorial
pip install "laspy[lazrs]" open3d "numpy==1.26.4"
```

O FlashAttention é opcional. Se ele não estiver disponível, as duas bibliotecas aceitam um `custom_config` que o desativa, o que tratamos no código de carregamento abaixo. O NumPy está fixado em 1.26.4 porque os repositórios observam que o Open3D ainda não suporta NumPy 2.x na configuração deles.

## Carregando os encoders pré-treinados

Os pesos são baixados do Hugging Face no primeiro uso e ficam em cache em `~/.cache/sonata/ckpt` ou `~/.cache/utonia/ckpt` (altere com `download_root`). Vamos escrever um helper que carrega qualquer um dos encoders e tem um fallback elegante quando o FlashAttention não está presente:

```python
import importlib.util

import torch


def has_flash_attn() -> bool:
    return importlib.util.find_spec("flash_attn") is not None


def load_encoder(name: str = "utonia", device: str = "cuda"):
    """Carrega um encoder PTv3 pré-treinado do Sonata ou do Utonia."""
    flash = has_flash_attn()

    if name.startswith("utonia"):
        import utonia

        # O Utonia lê a arquitetura do checkpoint; só o flash muda
        custom_config = None if flash else dict(enable_flash=False)
        model = utonia.model.load(
            name, repo_id="Pointcept/Utonia", custom_config=custom_config
        )
    elif name == "sonata":
        import sonata

        # O README do Sonata também reduz o tamanho do patch quando o flash está desativado
        custom_config = (
            None
            if flash
            else dict(enc_patch_size=[1024 for _ in range(5)], enable_flash=False)
        )
        model = sonata.model.load(
            "sonata", repo_id="facebook/sonata", custom_config=custom_config
        )
    else:
        raise ValueError(f"Unknown encoder: {name}")

    return model.to(device)
```

`utonia_small` e `utonia_tiny` são variantes mais leves. A largura das features delas é diferente da do modelo base e é lida automaticamente do checkpoint, e é por isso que nossa head de segmentação abaixo infere o tamanho da entrada em vez de fixá-lo no código.

## Preparando tiles LiDAR

Nosso exemplo ao longo do post é um dataset de LiDAR aéreo no formato LAS/LAZ com códigos de classificação ASPRS. Se precisar relembrar o formato, veja [Introduction to .LAS and .LAZ Point Cloud Formats](/posts/las-laz-format/); para dividir grandes levantamentos em tiles, [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/) mostra como fazer isso com `filters.splitter`.

### Lendo pontos e rótulos

Os encoders esperam `coord`, `color` e `normal`. Arquivos LAS raramente contêm normais, então as estimamos com o Open3D. Também remapeamos os códigos ASPRS para um conjunto compacto de classes de treinamento e centralizamos cada tile para que as coordenadas sejam pequenas:

```python
import laspy
import numpy as np
import open3d as o3d

# Código ASPRS -> classe de treinamento (todo o resto é ignorado)
ASPRS_TO_CLASS = {2: 0, 3: 1, 4: 1, 5: 1, 6: 2, 9: 3}  # solo, vegetação, edificação, água
CLASS_NAMES = ["ground", "vegetation", "building", "water"]
IGNORE_INDEX = -1


def estimate_normals(coord: np.ndarray, radius: float = 1.0) -> np.ndarray:
    pcd = o3d.geometry.PointCloud(o3d.utility.Vector3dVector(coord))
    pcd.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius, max_nn=30)
    )
    pcd.orient_normals_to_align_with_direction([0.0, 0.0, 1.0])
    return np.asarray(pcd.normals, dtype=np.float32)


def load_tile(path: str) -> dict:
    las = laspy.read(path)
    coord = np.vstack([las.x, las.y, las.z]).T.astype(np.float64)
    coord -= coord.mean(axis=0)  # centraliza o tile
    coord = coord.astype(np.float32)

    if {"red", "green", "blue"} <= set(las.point_format.dimension_names):
        # O LAS armazena cor em 16 bits; os transforms esperam 0-255
        color = np.vstack([las.red, las.green, las.blue]).T / 256.0
    else:
        color = np.zeros_like(coord)  # os READMEs recomendam preencher com zeros
    color = color.astype(np.float32)

    lut = np.full(256, IGNORE_INDEX, dtype=np.int64)
    for code, cls in ASPRS_TO_CLASS.items():
        lut[code] = cls
    segment = lut[np.asarray(las.classification, dtype=np.int64)]

    return dict(
        coord=coord,
        color=color,
        normal=estimate_normals(coord),
        segment=segment,
    )
```

Canais ausentes devem ser **preenchidos com zeros** em vez de descartados, porque a camada de entrada do encoder pré-treinado espera um número fixo de canais de features.

### O pipeline de transforms

O Utonia expõe uma função de conveniência `utonia.transform.default(...)`. Seu primeiro argumento, `scale`, controla a granularidade (valores maiores dão resultados mais finos); a demo outdoor oficial usa `0.2` com `apply_z_positive=False`. Para o Sonata, o pipeline padrão é `sonata.transform.default()`; o pipeline explícito do README usa `GridSample` com `grid_size=0.02`, o que reflete seus dados de treinamento em escala indoor:

```python
import utonia
import sonata


def build_transform(name: str):
    if name.startswith("utonia"):
        # LiDAR outdoor: sem deslocamento z-positive, coordenadas não normalizadas
        return utonia.transform.default(
            0.2, apply_z_positive=False, normalize_coord=False
        )
    return sonata.transform.default()
```

O valor de `scale` é um hiperparâmetro que vale a pena ajustar para o seu sensor e a sua densidade de pontos. Os pipelines padrão incluem o `GridSample`, que retorna o índice `inverse` do qual dependemos para mapear as predições de volta a cada ponto original.

## Da saída hierárquica para features por ponto

Chamar o encoder retorna o nível **mais grosseiro** da hierarquia. Para obter um vetor de features por ponto (amostrado pela grade), percorra de volta os links `pooling_parent`, concatenando as features de cada nível com as features do filho reamostradas. É exatamente isso que as demos oficiais de segmentação (`demo/2_sem_seg.py` nos dois repositórios) fazem antes de aplicar sua head linear:

```python
def upcast_features(point):
    """Sobe pela hierarquia de pooling, concatenando as features em cada nível."""
    while "pooling_parent" in point.keys():
        parent = point.pop("pooling_parent")
        inverse = point.pop("pooling_inverse")
        parent.feat = torch.cat([parent.feat, point.feat[inverse]], dim=-1)
        point = parent
    return point
```

O `point.feat` resultante tem uma linha por voxel produzido pelo `GridSample`. Indexar com `point.inverse` o mapeia de volta aos pontos **originais**, então podemos calcular a loss contra os rótulos originais.

Antes de treinar qualquer coisa, vale a pena executar as demos de visualização PCA de qualquer um dos repositórios em um dos seus tiles (por exemplo `python demo/7_pca_outdoor.py` no Utonia). Se telhados, árvores e solo aparecem com cores distintas na projeção PCA, as features já separam suas classes e uma pequena head vai se sair bem.

## Construindo o modelo de segmentação

Encapsulamos o encoder e a head em um único `nn.Module`. A head usa `nn.LazyLinear`, então a largura da sua entrada é inferida no primeiro forward pass, independentemente de qual variante do encoder carregarmos:

```python
import torch.nn as nn


class FoundationSegmenter(nn.Module):
    def __init__(self, encoder, num_classes: int, head: str = "linear"):
        super().__init__()
        self.encoder = encoder
        if head == "linear":
            self.head = nn.LazyLinear(num_classes)
        else:
            self.head = nn.Sequential(
                nn.LazyLinear(256),
                nn.LayerNorm(256),
                nn.GELU(),
                nn.Dropout(0.1),
                nn.Linear(256, num_classes),
            )

    def forward(self, data_dict: dict) -> torch.Tensor:
        point = self.encoder(data_dict)
        point = upcast_features(point)
        feat = point.feat[point.inverse]  # (N_original, C)
        return self.head(feat.float())
```

Lembre-se de que o `LazyLinear` precisa ver um batch antes de você construir o otimizador; caso contrário, seus parâmetros ainda não estarão inicializados. Fazemos esse aquecimento no script de treinamento.

### Movendo uma amostra para a GPU

Os transforms retornam um dict de tensores e metadados. Seguindo os READMEs, movemos apenas os tensores:

```python
def to_device(data_dict: dict, device: str = "cuda") -> dict:
    for key, value in data_dict.items():
        if isinstance(value, torch.Tensor):
            data_dict[key] = value.to(device, non_blocking=True)
    return data_dict


def prepare(sample: dict, transform, device: str = "cuda"):
    labels = torch.from_numpy(sample["segment"]).to(device)
    # Copia os arrays: alguns transforms os modificam in place (veja abaixo)
    data = {k: v.copy() for k, v in sample.items() if k != "segment"}
    data = to_device(transform(data), device)
    return data, labels
```

Mantemos os rótulos originais fora do transform e os comparamos com `feat[point.inverse]`, para que o código de treinamento não dependa de quais chaves a etapa `Collect` de cada biblioteca mantém.

O `.copy()` não é opcional. Vários transforms no estilo Pointcept escrevem nos arrays de entrada em vez de retornar novos: o `RandomScale` do Utonia faz `data_dict["coord"] *= scale`, e o `CenterShift` subtrai in place. Como mantemos os tiles em memória e os transformamos de novo a cada passo, pular a cópia encolheria as coordenadas armazenadas por um fator de 0,2 cada vez que um tile fosse usado, até que todos os pontos colapsassem no mesmo voxel. As demos oficiais nunca esbarram nisso porque transformam cada nuvem apenas uma vez.

## Estratégia 1: linear probing

O linear probing congela o encoder e treina apenas a head. Ele é rápido, precisa de pouca memória e diz o quão boas as features pré-treinadas são para as suas classes:

```python
def configure_linear_probe(model: FoundationSegmenter):
    model.encoder.eval()
    for p in model.encoder.parameters():
        p.requires_grad = False
    return torch.optim.AdamW(model.head.parameters(), lr=1e-3, weight_decay=0.01)
```

Como nenhum gradiente passa pelo encoder, você pode até pré-calcular e salvar as features em disco, e depois treinar a head na CPU em segundos. Isso faz do linear probing um excelente primeiro experimento e uma forma barata de comparar Sonata, Utonia e as variantes menores do Utonia nos seus dados.

## Estratégia 2: fine-tuning completo

Quando o probe estabilizar, descongele o encoder. A regra principal é atualizar os pesos pré-treinados de forma **muito mais suave** que a head recém-inicializada; caso contrário, você destrói as representações pelas quais veio. Grupos de parâmetros com taxas de aprendizado diferentes resolvem isso:

```python
def configure_finetune(model: FoundationSegmenter, base_lr: float = 2e-3):
    model.encoder.train()
    for p in model.encoder.parameters():
        p.requires_grad = True
    return torch.optim.AdamW(
        [
            {"params": model.encoder.parameters(), "lr": base_lr * 0.1},
            {"params": model.head.parameters(), "lr": base_lr},
        ],
        weight_decay=0.05,
    )
```

Um meio-termo comum é congelar os estágios iniciais e fazer o fine-tuning apenas dos últimos blocos do encoder, o que reduz o uso de memória e o overfitting em datasets pequenos. Inspecione `model.encoder.named_parameters()` para escolher quais blocos descongelar.

## Medindo o mIoU

Antes de escrever o loop de treinamento, precisamos de uma métrica de validação. Usamos o **mean IoU** sobre os pontos em resolução completa, acumulando uma matriz de confusão em todos os tiles de validação para que tiles grandes pesem mais do que os pequenos:

```python
@torch.no_grad()
def evaluate(model, tiles, transform, num_classes=len(CLASS_NAMES)):
    model.eval()
    conf = torch.zeros(num_classes, num_classes, dtype=torch.long, device=DEVICE)

    for sample in tiles:
        data, labels = prepare(sample, transform, DEVICE)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            preds = model(data).argmax(dim=-1)

        valid = labels != IGNORE_INDEX
        idx = labels[valid] * num_classes + preds[valid]
        conf += torch.bincount(idx, minlength=num_classes**2).view(
            num_classes, num_classes
        )

    tp = conf.diag().float()
    union = conf.sum(0).float() + conf.sum(1).float() - tp
    present = union > 0
    return (tp[present] / union[present]).mean().item()
```

O `GridSample` em `mode="train"` escolhe um ponto aleatório por voxel com o NumPy, então duas avaliações do mesmo modelo podem diferir um pouco. Para os números finais, chame `np.random.seed(0)` antes de `evaluate()` para que a amostragem de voxels, e portanto a métrica, seja repetível entre execuções.

## O loop de treinamento

As nuvens de pontos têm um número diferente de pontos por tile, então a abordagem robusta mais simples é **um tile por passo** com acumulação de gradientes. (As duas bibliotecas suportam agrupar várias nuvens em um batch concatenando-as e adicionando uma chave de índice `batch`, mas um tile por passo mantém o código curto.) Treinamos com autocast em bfloat16, que o FlashAttention exige de qualquer forma, e usamos cross-entropy por ponto que ignora os pontos sem rótulo:

```python
import math
import random
from pathlib import Path

DEVICE = "cuda"
ENCODER = "utonia"  # ou "utonia_small", "utonia_tiny", "sonata"
STRATEGY = "linear"  # ou "finetune"
NUM_EPOCHS = 30
ACCUM_STEPS = 4

# Um arquivo LAS/LAZ por tile, já separados em pastas train e val
train_paths = sorted(Path("data/train").glob("*.la[sz]"))
val_paths = sorted(Path("data/val").glob("*.la[sz]"))

train_tiles = [load_tile(p) for p in train_paths]
val_tiles = [load_tile(p) for p in val_paths]

transform = build_transform(ENCODER)
encoder = load_encoder(ENCODER, DEVICE)
model = FoundationSegmenter(
    encoder,
    num_classes=len(CLASS_NAMES),
    head="linear" if STRATEGY == "linear" else "mlp",
).to(DEVICE)

# Materializa os pesos do LazyLinear antes de criar o otimizador
with torch.no_grad(), torch.autocast("cuda", dtype=torch.bfloat16):
    model(prepare(train_tiles[0], transform, DEVICE)[0])

if STRATEGY == "linear":
    optimizer = configure_linear_probe(model)
else:
    optimizer = configure_finetune(model)

steps_per_epoch = math.ceil(len(train_tiles) / ACCUM_STEPS)
scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
    optimizer, T_max=NUM_EPOCHS * steps_per_epoch
)
criterion = nn.CrossEntropyLoss(ignore_index=IGNORE_INDEX)

for epoch in range(NUM_EPOCHS):
    model.head.train()
    if STRATEGY == "finetune":
        model.encoder.train()
    random.shuffle(train_tiles)

    for step, sample in enumerate(train_tiles):
        data, labels = prepare(sample, transform, DEVICE)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            logits = model(data)
        loss = criterion(logits.float(), labels) / ACCUM_STEPS
        loss.backward()

        # Dá o passo a cada ACCUM_STEPS tiles, e no último tile da época para que
        # gradientes restantes nunca vazem para a próxima época
        if (step + 1) % ACCUM_STEPS == 0 or step + 1 == len(train_tiles):
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            optimizer.step()
            scheduler.step()
            optimizer.zero_grad(set_to_none=True)

    val_miou = evaluate(model, val_tiles, transform)
    print(f"epoch {epoch:02d}  val mIoU {val_miou:.3f}")
```

Observe que o transform é aplicado a cada passo, e é por isso que `prepare()` copia os arrays primeiro. Os pipelines padrão adicionam muito pouca aleatoriedade: o `RandomScale` do Utonia recebe `scale=[s, s]`, então sempre multiplica pelo mesmo fator (ele atua como uma conversão de unidades, não como um augmentation), e a única parte aleatória é o `GridSample` em `mode="train"`, que escolhe um ponto diferente dentro de cada voxel a cada chamada. Se o seu dataset for pequeno, adicione augmentations reais, como rotação aleatória em torno do eixo z, flips aleatórios e jitter, a um pipeline `Compose` personalizado usado só no treinamento. Gradient clipping e precisão mista são abordados com mais detalhes em [Advanced Techniques in PyTorch](/posts/advanced-techniques-in-pytorch/).

## Comparação com o PointNet++

Para saber se um foundation model vale a complexidade extra, treine o modelo `PointNet2Seg` do [post sobre PointNet++](/posts/semantic-segmentation-pointnet-plus-plus/) com **os mesmos tiles, o mesmo mapeamento de classes e a mesma divisão de validação**, e reporte a mesma métrica de `evaluate`. Depois compare nos eixos que realmente orientam a decisão:

| Pergunta                         | Como medir                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| Acurácia com todos os rótulos    | mIoU de validação do PointNet++ vs. linear probe vs. fine-tuning completo                          |
| Eficiência de rótulos            | Repita com 1%, 10% e 100% dos tiles de treinamento                                                 |
| Comportamento por classe         | IoU por classe, especialmente de classes raras como água                                           |
| Custo de treinamento             | Parâmetros treináveis e horas de GPU até a convergência                                            |
| Custo de inferência              | Pontos por segundo e pico de memória da GPU em um tile completo                                    |
| Licenciamento                    | Você pode distribuir pesos CC-BY-NC? Se não, o PointNet++ (ou o seu próprio pré-treinamento) vence por padrão |

A curva de eficiência de rótulos é onde os foundation models costumam brilhar, e é exatamente o que o experimento com 1% do ScanNet do artigo do Sonata mede. Não presuma que esse resultado se transfere para o seu sensor: LiDAR aéreo com pontos esparsos e sem cor é diferente de escaneamentos indoor RGB-D densos, e é por isso que medir nos seus próprios dados importa.

## Dicas práticas

- **Comece pelo Utonia para LiDAR outdoor.** Ele é treinado em vários domínios, e as variantes `utonia_tiny` e `utonia_small` são úteis para iterar rápido antes de escalar.
- **Ajuste a escala da grade.** O argumento `scale` (Utonia) ou `grid_size` (Sonata) determina quantos voxels o encoder vê; grosseiro demais perde estruturas finas como linhas de energia, fino demais esgota a memória da GPU. O pipeline padrão do Utonia escala as coordenadas por `scale` e depois voxeliza com uma grade de 0.01, então o tamanho efetivo do voxel é `0.01 / scale`: com `scale=0.2` e coordenadas em metros, isso dá 5 cm, o que mantém quase todos os pontos de um levantamento aéreo típico.
- **Preencha com zeros os canais ausentes.** Muitos datasets LiDAR não têm RGB. Use zeros em `color` e considere comparar com e sem normais estimadas.
- **Faça o probe antes do fine-tuning.** Um linear probe leva minutos e diz em qual encoder e escala vale a pena investir.
- **Fique de olho na memória.** O fine-tuning completo do PTv3 em tiles grandes consome muita memória; divida os tiles em tamanhos menores, congele os estágios iniciais ou use gradient checkpointing.
- **Reproduza em escala com o Pointcept.** Para treinamento multi-GPU, as configs e os data loaders oficiais ficam na base de código do Pointcept, que os dois projetos indicam para pré-treinamento e reprodução.

## Conclusão

Os foundation models para nuvens de pontos mudam a segmentação semântica de "projetar e treinar uma rede" para "escolher um encoder e adaptá-lo". O Sonata e o Utonia oferecem encoders Point Transformer V3 pré-treinados com uma interface simples: entra um dict, saem features. Com algumas dezenas de linhas de PyTorch, você pode levar suas features hierárquicas até cada ponto, acoplar uma head de tamanho inferido automaticamente e treiná-la como um linear probe barato ou como um fine-tuning completo com taxas de aprendizado diferenciadas. O PointNet++ continua sendo a forma mais clara de entender o aprendizado baseado em pontos e um baseline necessário, mas medir os dois nos seus próprios tiles, especialmente com poucos rótulos, vai dizer rapidamente se um foundation model tem lugar no seu pipeline de LiDAR. Só lembre-se de verificar a licença não comercial dos pesos antes de colocar em produção.

## Referências

- [Repositório do Sonata no GitHub (facebookresearch/sonata)](https://github.com/facebookresearch/sonata)
- [Sonata: Self-Supervised Learning of Reliable Point Representations (arXiv 2503.16429)](https://arxiv.org/abs/2503.16429)
- [Repositório do Utonia no GitHub (pointcept/utonia)](https://github.com/pointcept/utonia)
- [Pesos do Utonia no Hugging Face (Pointcept/Utonia)](https://huggingface.co/Pointcept/Utonia)
- [Utonia: Toward One Encoder for All Point Clouds (arXiv 2603.03283)](https://arxiv.org/abs/2603.03283)
- [Base de código do Pointcept](https://github.com/Pointcept/Pointcept)
