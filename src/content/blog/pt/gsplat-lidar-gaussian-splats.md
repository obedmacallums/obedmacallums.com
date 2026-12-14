---
author: Obed Macallums
pubDatetime: 2026-12-08T01:33:46Z
title: "Treinando Gaussian Splats a partir de LiDAR com gsplat"
featured: false
draft: false
tags:
  - gaussian-splatting
  - lidar
  - 3d
  - pytorch
  - point-cloud
description: "Inicialize Gaussian splats 3D a partir de uma nuvem de pontos LiDAR colorida e treine-os com gsplat. Carregue e recentralize um arquivo LAS/LAZ, construa Gaussianas a partir dos pontos, supervisione o treinamento com fotos e profundidade LiDAR projetada, exporte um PLY Gaussiano padrão e renderize o resultado no Open3D. Também aborda o novo trabalho de rasterização LiDAR no branch main do gsplat."
translationOf: "gsplat-lidar-gaussian-splats"
sourceHash: "c7b1bd90e1f39c7cd072a0829b40ea005c6db5afac6db786d1f8f0361269b1c3"
translatedAt: "2026-12-14T23:10:44.131Z"
---

A maioria dos pipelines de 3D Gaussian Splatting começa pela nuvem de pontos esparsa que o COLMAP produz. Se você já tem um **escaneamento LiDAR** do local, você tem algo muito melhor: milhões de pontos metricamente precisos em um sistema de coordenadas conhecido. Neste tutorial, usamos esse escaneamento como ponto de partida para uma cena de Gaussian splats. Nós a treinamos com o [gsplat](https://github.com/nerfstudio-project/gsplat), uma biblioteca CUDA para rasterização de Gaussianas criada pela equipe do Nerfstudio, e a supervisionamos tanto com fotos quanto com profundidade LiDAR. No final, exportamos um PLY Gaussiano padrão e o abrimos no Open3D.

## Índice

## Por que inicializar splats a partir de LiDAR?

Em [Gaussian Splatting vs. Traditional Photogrammetry](/posts/gaussian-splatting-vs-traditional-photogrammetry/) vimos que o 3DGS otimiza um conjunto de Gaussianas anisotrópicas, partindo de uma nuvem de pontos inicial. A origem dessa nuvem de pontos importa muito:

- **Geometria**: os pontos de SfM são esparsos e se concentram em áreas com textura. O LiDAR cobre paredes brancas, estradas e sombras igualmente bem, então menos Gaussianas precisam ser criadas do zero durante a densificação.
- **Escala**: uma reconstrução do COLMAP tem escala e orientação arbitrárias. Um escaneamento LiDAR é métrico e georreferenciado, então a cena treinada herda unidades do mundo real.
- **Supervisão de profundidade**: o mesmo escaneamento pode ser projetado em cada câmera para produzir mapas de profundidade esparsos. Uma loss de profundidade então impede que o otimizador "pinte" o fundo sobre floaters na frente das câmeras.

A contrapartida é que você precisa de **poses de câmera no mesmo sistema de coordenadas do escaneamento**. Sistemas de mapeamento móvel e mochilas com um rig de câmeras calibrado fornecem isso diretamente. Caso contrário, você precisa primeiro alinhar uma reconstrução fotogramétrica ao escaneamento, por exemplo com as técnicas de [Point Cloud Registration with Open3D](/posts/point-cloud-registration-open3d/).

## O que o gsplat oferece

O gsplat é uma biblioteca, não uma aplicação. Seus principais blocos de construção são:

- `gsplat.rasterization`: um rasterizador diferenciável. Ele recebe médias, quatérnios, escalas, opacidades e cores (ou coeficientes SH) das Gaussianas, além das matrizes de câmera, e retorna imagens renderizadas, alphas e um dicionário `meta`.
- `gsplat.DefaultStrategy`: o controle adaptativo de densidade do artigo original do 3DGS (clone, split, prune e reset de opacidade), empacotado como hooks que você chama em torno de `backward()`.
- `gsplat.export_splats`: grava os parâmetros treinados em um arquivo PLY Gaussiano (ou `.splat` / PLY comprimido).

O repositório também inclui um `simple_trainer.py` completo para datasets do COLMAP. Aqui, em vez disso, escrevemos à mão um loop de treinamento compacto, porque isso facilita conectar uma nuvem de pontos LiDAR e uma loss de profundidade LiDAR.

### Uma observação sobre a nova rasterização LiDAR

Em março de 2026, o branch `main` do gsplat ganhou **rasterização LiDAR**: modelos de sensores LiDAR rotativos, renderização via `eval3d` e saídas de profundidade ou distância de retorno, com um extra opcional instalado via `pip install "gsplat[lidar]"`. Isso torna possível renderizar a cena de splats _como um sensor LiDAR a veria_ e treinar diretamente contra os retornos LiDAR brutos, que é o que simuladores de direção como o SplatAD precisam.

No momento em que escrevo, esse trabalho está **apenas no `main`**. A versão mais recente no PyPI ainda é a 1.5.3, e a API de LiDAR ainda está mudando. Por isso, este tutorial usa o rasterizador de câmera estável e usa o escaneamento LiDAR para **inicialização e supervisão por profundidade projetada**. Essa abordagem funciona com o pacote publicado e com qualquer escaneamento que tenha fotos registradas.

## Requisitos e instalação

Você precisa de uma GPU NVIDIA com CUDA e de um build do PyTorch compatível com o seu CUDA toolkit. Instale primeiro o PyTorch, seguindo o seletor em pytorch.org, e depois o restante:

```bash
python -m venv .venv
source .venv/bin/activate
# Instale primeiro o PyTorch para a sua versão do CUDA, depois:
pip install gsplat "laspy[lazrs]" numpy scipy pillow torchmetrics "open3d>=0.20"
```

O pacote do gsplat no PyPI compila seus kernels CUDA na primeira vez que você os importa, o que pode levar alguns minutos. Wheels pré-compiladas para algumas combinações de Python, PyTorch e CUDA estão listadas no README do gsplat.

Verifique a instalação:

```python
import gsplat
import torch

print("gsplat", gsplat.__version__)
print("CUDA available:", torch.cuda.is_available())
device = torch.device("cuda")
```

## Preparando os dados de entrada

O tutorial assume a seguinte estrutura:

```text
data/
├── scan.laz          # nuvem de pontos LiDAR colorida
├── cameras.json      # intrínsecos e poses no CRS do escaneamento
└── images/
    ├── 0000.jpg
    ├── 0001.jpg
    └── ...
```

Não existe um padrão único para poses de câmera vindas de sistemas de mapeamento, então usamos um formato JSON mínimo. Cada frame armazena uma matriz intrínseca pinhole (para imagens **sem distorção**) e uma matriz 4×4 **camera-to-world** na convenção do OpenCV (x para a direita, y para baixo, z para frente), com a translação no mesmo CRS do arquivo LAS:

```json
{
  "frames": [
    {
      "file_path": "0000.jpg",
      "fx": 1450.2,
      "fy": 1450.2,
      "cx": 960.0,
      "cy": 540.0,
      "camera_to_world": [
        [0.0, 0.0, 1.0, 345120.51],
        [-1.0, 0.0, 0.0, 6295410.27],
        [0.0, -1.0, 0.0, 512.84],
        [0.0, 0.0, 0.0, 1.0]
      ]
    }
  ]
}
```

Se suas poses vêm do COLMAP ou do Nerfstudio (convenção OpenGL), converta-as para esse formato antes de começar.

## Carregando e recentralizando o escaneamento LiDAR

Lemos o escaneamento com `laspy`, como em [Introduction to .LAS and .LAZ Point Cloud Formats](/posts/las-laz-format/). Coordenadas projetadas como UTM têm valores na casa das centenas de milhares ou dos milhões de metros. Em `float32`, que é o que a GPU usa, o espaçamento entre valores representáveis é de cerca de 3 cm a 300.000 m e de 0,5 m a 6.000.000 m, então primeiro **subtraímos um offset em float64** e trabalhamos em coordenadas locais:

```python
import json
from pathlib import Path

import laspy
import numpy as np

DATA_DIR = Path("data")
LAS_PATH = DATA_DIR / "scan.laz"
CAMERAS_PATH = DATA_DIR / "cameras.json"
IMAGES_DIR = DATA_DIR / "images"
OUT_DIR = Path("output")
OUT_DIR.mkdir(exist_ok=True)

las = laspy.read(LAS_PATH)
xyz = np.column_stack(
    [np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)]
).astype(np.float64)

offset = xyz.mean(axis=0)  # float64, guarde-o para voltar ao CRS
points_local = (xyz - offset).astype(np.float32)

dims = set(las.point_format.dimension_names)
if {"red", "green", "blue"} <= dims:
    rgb = np.column_stack([las.red, las.green, las.blue]).astype(np.float32)
    # O LAS armazena cor em 16 bits, mas alguns writers usam apenas a faixa 0-255
    rgb /= 65535.0 if rgb.max() > 255 else 255.0
else:
    # Sem cor: começa em cinza, as fotos vão corrigir isso
    rgb = np.full((len(xyz), 3), 0.5, dtype=np.float32)

print(f"{len(points_local):,} points, offset = {offset}")
```

### Downsampling por voxel

Um escaneamento denso pode ter dezenas de milhões de pontos, muito mais do que você quer como Gaussianas iniciais. Uma grade de voxels mantém um ponto médio por célula. Aqui ela é implementada em NumPy puro, usando `np.bincount` para calcular a média dos pontos e das cores em cada voxel:

```python
def voxel_downsample(points, colors, voxel_size):
    keys = np.floor(points / voxel_size).astype(np.int64)
    _, inverse, counts = np.unique(
        keys, axis=0, return_inverse=True, return_counts=True
    )
    inverse = inverse.reshape(-1)  # o NumPy 2 pode retornar um array 2D
    n = counts.size
    out_pts = np.empty((n, 3), dtype=np.float64)
    out_rgb = np.empty((n, 3), dtype=np.float64)
    for c in range(3):
        out_pts[:, c] = np.bincount(inverse, weights=points[:, c], minlength=n)
        out_rgb[:, c] = np.bincount(inverse, weights=colors[:, c], minlength=n)
    out_pts /= counts[:, None]
    out_rgb /= counts[:, None]
    return out_pts.astype(np.float32), out_rgb.astype(np.float32)


VOXEL_SIZE = 0.05  # metros
init_points, init_rgb = voxel_downsample(points_local, rgb, VOXEL_SIZE)
print(f"{len(init_points):,} initial Gaussians")
```

Um voxel de 5 cm é um ponto de partida razoável para cenas na escala de um edifício. Para objetos pequenos, use um voxel menor, e para grandes áreas externas, um maior. O objetivo é ter entre algumas centenas de milhares e alguns milhões de Gaussianas iniciais.

## Carregando câmeras e imagens

Cada pose de câmera é levada para o mesmo referencial local subtraindo o offset do centro da câmera, novamente em float64. O gsplat quer matrizes **world-to-camera** (`viewmats`), então invertemos a pose. Opcionalmente, as imagens são reduzidas, e os intrínsecos são escalados junto com elas:

```python
import torch
from PIL import Image

DOWNSCALE = 2  # 1 = resolução completa

with open(CAMERAS_PATH) as fh:
    frames = json.load(fh)["frames"]

cameras = []
for frame in frames:
    img = Image.open(IMAGES_DIR / frame["file_path"]).convert("RGB")
    width, height = img.width // DOWNSCALE, img.height // DOWNSCALE
    img = img.resize((width, height), Image.BICUBIC)

    c2w = np.asarray(frame["camera_to_world"], dtype=np.float64)
    c2w[:3, 3] -= offset
    w2c = np.linalg.inv(c2w)

    K = np.array(
        [
            [frame["fx"] / DOWNSCALE, 0.0, frame["cx"] / DOWNSCALE],
            [0.0, frame["fy"] / DOWNSCALE, frame["cy"] / DOWNSCALE],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float32,
    )
    cameras.append(
        {
            "image": torch.from_numpy(np.asarray(img, dtype=np.float32) / 255.0),
            "w2c": torch.from_numpy(w2c.astype(np.float32)),
            "K": torch.from_numpy(K),
            "width": width,
            "height": height,
            "center": c2w[:3, 3],
        }
    )

# Separa uma a cada 8 imagens para avaliação
test_ids = list(range(0, len(cameras), 8))
train_ids = [i for i in range(len(cameras)) if i not in test_ids]

centers = np.stack([c["center"] for c in cameras])
scene_scale = float(np.linalg.norm(centers - centers.mean(axis=0), axis=1).max() * 1.1)
print(f"{len(train_ids)} train / {len(test_ids)} test views, scene_scale={scene_scale:.2f}")
```

`scene_scale` segue a heurística do `simple_trainer.py` do gsplat, que usa o raio das posições das câmeras. Ele escala a taxa de aprendizado das médias e os limiares de tamanho 3D da estratégia de densificação.

## Projetando o LiDAR em mapas de profundidade esparsos

Para a loss de profundidade, projetamos o escaneamento em cada câmera de treinamento. Cada ponto é transformado para coordenadas da câmera, projetado com `K` e gravado no seu pixel. Quando vários pontos caem no mesmo pixel, `scatter_reduce` com `"amin"` mantém o mais próximo (um z-buffer simples):

```python
@torch.no_grad()
def lidar_depth_map(points, w2c, K, width, height, min_depth=0.1):
    R, t = w2c[:3, :3], w2c[:3, 3]
    cam = points @ R.T + t
    z = cam[:, 2]
    front = z > min_depth
    cam, z = cam[front], z[front]

    u = torch.floor(K[0, 0] * cam[:, 0] / z + K[0, 2]).long()
    v = torch.floor(K[1, 1] * cam[:, 1] / z + K[1, 2]).long()
    inside = (u >= 0) & (u < width) & (v >= 0) & (v < height)
    u, v, z = u[inside], v[inside], z[inside]

    depth = torch.full((height * width,), float("inf"), device=points.device)
    depth.scatter_reduce_(0, v * width + u, z, reduce="amin")
    depth[torch.isinf(depth)] = 0.0  # 0 = sem medição LiDAR
    return depth.view(height, width)


lidar_points_gpu = torch.from_numpy(points_local).to(device)
for cam in cameras:
    cam["lidar_depth"] = lidar_depth_map(
        lidar_points_gpu, cam["w2c"].to(device), cam["K"].to(device),
        cam["width"], cam["height"],
    ).cpu()

coverage = np.mean([(c["lidar_depth"] > 0).float().mean().item() for c in cameras])
print(f"Average LiDAR pixel coverage: {coverage:.1%}")
del lidar_points_gpu
```

Projetamos o escaneamento em resolução completa em vez do reduzido, para que os mapas de profundidade fiquem o mais densos possível. Lembre-se de que esse z-buffer funciona por pixel. Onde o escaneamento projetado é esparso, um ponto distante pode aparecer por uma brecha entre pontos próximos, então algumas amostras de profundidade ficam erradas nas bordas de oclusão. Uma loss L1 robusta com peso pequeno tolera bem isso.

## Inicializando Gaussianas a partir da nuvem de pontos

Agora transformamos os pontos reduzidos em parâmetros treináveis de Gaussianas. Seguimos as convenções do trainer do gsplat, porque `DefaultStrategy` e `export_splats` dependem delas:

- `means`: as posições dos pontos.
- `scales`: armazenadas em **espaço logarítmico**. A escala inicial de cada Gaussiana é a distância RMS até seus três vizinhos mais próximos, de modo que Gaussianas vizinhas se sobreponham levemente.
- `quats`: quatérnios aleatórios. O rasterizador não exige que estejam normalizados.
- `opacities`: armazenadas como **logits**, inicializadas em 0,1.
- `sh0` e `shN`: harmônicos esféricos. O termo DC vem da cor do LiDAR, e os termos de ordem superior começam em zero.

```python
from scipy.spatial import cKDTree

SH_DEGREE = 3
SH_C0 = 0.28209479177387814  # constante da base SH de ordem zero


def rgb_to_sh(rgb):
    return (rgb - 0.5) / SH_C0


tree = cKDTree(init_points)
knn_dists, _ = tree.query(init_points, k=4)  # o primeiro vizinho é o próprio ponto
dist_avg = np.sqrt((knn_dists[:, 1:] ** 2).mean(axis=1))
dist_avg = np.clip(dist_avg, 1e-4, None)

n = len(init_points)
sh = torch.zeros((n, (SH_DEGREE + 1) ** 2, 3))
sh[:, 0, :] = rgb_to_sh(torch.from_numpy(init_rgb))

params = torch.nn.ParameterDict(
    {
        "means": torch.nn.Parameter(torch.from_numpy(init_points)),
        "scales": torch.nn.Parameter(
            torch.log(torch.from_numpy(dist_avg).float()).unsqueeze(-1).repeat(1, 3)
        ),
        "quats": torch.nn.Parameter(torch.rand((n, 4))),
        "opacities": torch.nn.Parameter(torch.logit(torch.full((n,), 0.1))),
        "sh0": torch.nn.Parameter(sh[:, :1, :].clone()),
        "shN": torch.nn.Parameter(sh[:, 1:, :].clone()),
    }
).to(device)
```

`DefaultStrategy` clona, divide e poda Gaussianas **substituindo** os tensores em `params` e o estado correspondente do otimizador. É por isso que ele espera um otimizador por parâmetro, com exatamente um grupo de parâmetros cada e as mesmas chaves de `params`. As taxas de aprendizado são os padrões do `simple_trainer.py`, e a taxa de aprendizado das médias é multiplicada por `scene_scale`:

```python
LEARNING_RATES = {
    "means": 1.6e-4 * scene_scale,
    "scales": 5e-3,
    "quats": 1e-3,
    "opacities": 5e-2,
    "sh0": 2.5e-3,
    "shN": 2.5e-3 / 20,
}

optimizers = {
    name: torch.optim.Adam(
        [{"params": params[name], "lr": lr, "name": name}], eps=1e-15
    )
    for name, lr in LEARNING_RATES.items()
}
```

## Renderizando com gsplat

A função de renderização converte os parâmetros armazenados no que `rasterization` espera: escalas reais (`exp`), opacidades em `[0, 1]` (`sigmoid`) e coeficientes SH com formato `[N, K, 3]`. Com `render_mode="RGB+ED"`, a saída tem quatro canais: RGB e a **profundidade esperada**, que é normalizada pelo alpha acumulado. Essa é a profundidade z no espaço da câmera, a mesma grandeza dos nossos mapas de profundidade LiDAR.

```python
from gsplat import DefaultStrategy, export_splats, rasterization


def render(cam, sh_degree):
    renders, alphas, info = rasterization(
        means=params["means"],
        quats=params["quats"],
        scales=torch.exp(params["scales"]),
        opacities=torch.sigmoid(params["opacities"]),
        colors=torch.cat([params["sh0"], params["shN"]], dim=1),
        viewmats=cam["w2c"][None].to(device),  # [1, 4, 4]
        Ks=cam["K"][None].to(device),  # [1, 3, 3]
        width=cam["width"],
        height=cam["height"],
        sh_degree=sh_degree,
        packed=False,
        render_mode="RGB+ED",
    )
    # renders: [1, H, W, 4], alphas: [1, H, W, 1]
    return renders[0, ..., :3], renders[0, ..., 3], info
```

Passamos `packed=False` aqui e devemos passar o mesmo valor para a estratégia mais adiante, porque o formato dos resultados intermediários em `info` depende dele.

## O loop de treinamento

A loss combina três termos:

1. **L1** entre a imagem renderizada e a real.
2. **D-SSIM** (`1 - SSIM`), com peso 0,2 como no artigo original do 3DGS. Usamos `torchmetrics` para o SSIM.
3. **L1 de profundidade LiDAR**, avaliada apenas nos pixels com medição LiDAR e dividida por `scene_scale` para torná-la adimensional.

Os hooks de controle de densidade envolvem o backward pass. `step_pre_backward` chama `retain_grad()` nas médias 2D em `info`, para que seus gradientes possam ser acumulados. `step_post_backward` lê esses gradientes e decide quais Gaussianas clonar, dividir ou podar:

```python
import random

from torchmetrics.image import StructuralSimilarityIndexMeasure

MAX_STEPS = 30_000
SSIM_LAMBDA = 0.2
DEPTH_LAMBDA = 0.1
SH_DEGREE_INTERVAL = 1000  # habilita mais uma banda SH a cada N passos

ssim = StructuralSimilarityIndexMeasure(data_range=1.0).to(device)

strategy = DefaultStrategy(refine_stop_iter=15_000, verbose=True)
strategy.check_sanity(params, optimizers)
strategy_state = strategy.initialize_state(scene_scale=scene_scale)

# A taxa de aprendizado das médias decai para 1% do valor inicial, como no simple_trainer.py
means_scheduler = torch.optim.lr_scheduler.ExponentialLR(
    optimizers["means"], gamma=0.01 ** (1.0 / MAX_STEPS)
)

for step in range(MAX_STEPS):
    cam = cameras[random.choice(train_ids)]
    gt = cam["image"].to(device)  # [H, W, 3]
    lidar_depth = cam["lidar_depth"].to(device)  # [H, W]

    sh_degree = min(step // SH_DEGREE_INTERVAL, SH_DEGREE)
    rgb, depth, info = render(cam, sh_degree)

    strategy.step_pre_backward(params, optimizers, strategy_state, step, info)

    l1 = (rgb - gt).abs().mean()
    ssim_val = ssim(rgb.permute(2, 0, 1)[None], gt.permute(2, 0, 1)[None])
    loss = (1.0 - SSIM_LAMBDA) * l1 + SSIM_LAMBDA * (1.0 - ssim_val)

    valid = lidar_depth > 0
    if valid.any():
        depth_l1 = (depth[valid] - lidar_depth[valid]).abs().mean() / scene_scale
        loss = loss + DEPTH_LAMBDA * depth_l1

    loss.backward()
    for opt in optimizers.values():
        opt.step()
        opt.zero_grad(set_to_none=True)
    means_scheduler.step()

    strategy.step_post_backward(
        params, optimizers, strategy_state, step, info, packed=False
    )

    if step % 1000 == 0:
        print(
            f"step {step:6d} | loss {loss.item():.4f} | "
            f"gaussians {len(params['means']):,}"
        )
```

Algumas observações sobre este loop:

- A ordem importa. Os otimizadores dão o passo **antes** de `step_post_backward`, que é a mesma ordem do trainer do gsplat, para que a estratégia veja os parâmetros atualizados e possa redimensionar o estado do otimizador.
- O scheduler continua funcionando após a densificação, porque a estratégia troca os tensores **dentro** dos otimizadores existentes em vez de criar novos otimizadores.
- Por padrão, `DefaultStrategy` refina entre os passos 500 e 15.000. Definimos `refine_stop_iter` explicitamente para que seja fácil encurtá-lo em experimentos rápidos. Se você diminuir `MAX_STEPS`, diminua-o também.
- Com um escaneamento LiDAR externo, o número de Gaussianas pode crescer rápido. Se faltar memória na GPU, aumente `VOXEL_SIZE`, use `DOWNSCALE = 4` ou aumente `grow_grad2d` em `DefaultStrategy`.

### Avaliando em vistas separadas

O PSNR nas vistas que deixamos fora do treinamento diz se a cena generaliza ou se ela apenas memorizou as fotos de treinamento:

```python
@torch.no_grad()
def evaluate(ids):
    psnrs = []
    for i in ids:
        rgb, _, _ = render(cameras[i], SH_DEGREE)
        gt = cameras[i]["image"].to(device)
        mse = ((rgb.clamp(0.0, 1.0) - gt) ** 2).mean()
        psnrs.append((-10.0 * torch.log10(mse)).item())
    return float(np.mean(psnrs))


print(f"Test PSNR: {evaluate(test_ids):.2f} dB")
```

Um experimento útil é treinar a mesma cena duas vezes, uma com `DEPTH_LAMBDA = 0.0` e outra com supervisão de profundidade, e comparar o PSNR de teste e o número de floaters. A supervisão de profundidade costuma ajudar mais quando as câmeras cobrem a cena apenas a partir de um corredor estreito, como com câmeras montadas em veículos, onde a loss fotométrica sozinha deixa a profundidade ambígua.

## Exportando um PLY Gaussiano

`export_splats` grava os parâmetros no layout da implementação de referência do 3DGS: `x, y, z`, `f_dc_*`, `f_rest_*`, `opacity`, `scale_*` e `rot_*`. Ele espera os **valores brutos armazenados**, ou seja, log-escalas e opacidades em logit, que é exatamente o que está em `params`. Normalizamos os quatérnios antes de gravar, porque muitos visualizadores assumem quatérnios unitários:

```python
import torch.nn.functional as F

with torch.no_grad():
    export_splats(
        means=params["means"],
        scales=params["scales"],
        quats=F.normalize(params["quats"], dim=-1),
        opacities=params["opacities"],
        sh0=params["sh0"],
        shN=params["shN"],
        format="ply",
        save_to=str(OUT_DIR / "splats.ply"),
    )

# A cena está em coordenadas locais: guarde o offset para georreferenciá-la
with open(OUT_DIR / "offset.json", "w") as fh:
    json.dump({"offset": offset.tolist()}, fh)
```

O PLY é armazenado em float32 e em coordenadas **locais**, pelos mesmos motivos de precisão discutidos antes. Mantenha o `offset.json` ao lado dele. Para colocar os splats de volta no CRS do LiDAR, adicione o offset em um software que trabalhe com precisão dupla, ou como uma translação no nó da cena do seu visualizador.

`export_splats` também suporta `format="splat"` e `format="ply_compressed"`. Lembre-se de que `.splat` descarta os coeficientes SH de ordem superior.

## Visualizando o resultado no Open3D

Como mostrado em [Rendering 3D Gaussian Splats in Open3D 0.20](/posts/open3d-gaussian-splat-rendering/), o Open3D 0.20 consegue renderizar arquivos PLY Gaussianos diretamente. Podemos exibir os splats treinados ao lado do escaneamento LiDAR original, ambos no mesmo referencial local:

```python
import open3d as o3d

splats = o3d.t.io.read_point_cloud(str(OUT_DIR / "splats.ply"))
print("Trained splats:", len(splats.point.positions))

splat_mat = o3d.visualization.rendering.MaterialRecord()
splat_mat.shader = "gaussianSplat"

# Mostra o escaneamento ao lado dos splats, deslocado em x pela largura da cena
# mais um espaço de 2 m para que não se sobreponham
x_extent = float(init_points[:, 0].max() - init_points[:, 0].min())
scan = o3d.geometry.PointCloud()
scan.points = o3d.utility.Vector3dVector(init_points.astype(np.float64))
scan.colors = o3d.utility.Vector3dVector(init_rgb.astype(np.float64))
scan.translate([x_extent + 2.0, 0.0, 0.0])

o3d.visualization.draw(
    [
        {"name": "splats", "geometry": splats, "material": splat_mat},
        {"name": "lidar", "geometry": scan},
    ],
    title="Gaussian splats trained from LiDAR",
    show_ui=True,
    show_skybox=False,
    bg_color=(0.0, 0.0, 0.0, 1.0),
)
```

Como a cena é métrica e Z-up (como a maioria dos CRSs de LiDAR), não é necessária nenhuma rotação de 180°, ao contrário de cenas treinadas a partir de poses do COLMAP. Se a navegação da câmera parecer estranha, lembre-se de que o vetor up padrão do Open3D é +Y.

## Dicas práticas

- **Verifique o alinhamento primeiro.** Antes de treinar, sobreponha a profundidade LiDAR projetada em algumas imagens. Se as bordas não coincidirem, o problema está nas poses, nos intrínsecos ou na sincronização de tempo, e nenhuma quantidade de treinamento vai corrigir isso.
- **Limpe o escaneamento.** Remova objetos em movimento (pedestres, carros) e ruído antes da inicialização. Os códigos de classificação são úteis aqui: por exemplo, mantenha apenas as classes de solo, edificação e vegetação com um pipeline do PDAL, como mostrado em [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/).
- **Remova a distorção das imagens.** O modelo pinhole acima assume imagens sem distorção. O gsplat também suporta modelos de câmera com distorção via 3DGUT (`with_ut=True` e os argumentos de coeficientes de distorção de `rasterization`), mas remover a distorção de antemão é mais simples.
- **Cuidado com o céu.** O LiDAR não tem retornos do céu, então a supervisão de profundidade não o restringe. Gaussianas grandes de fundo ou uma máscara de céu são soluções comuns.
- **Comece pequeno.** Treine em uma área recortada e com `DOWNSCALE = 4` por alguns milhares de passos para verificar o pipeline inteiro antes de iniciar uma execução completa de 30 mil passos.

## Conclusão

Um escaneamento LiDAR é um excelente ponto de partida para Gaussian splatting. Ele oferece uma inicialização densa, métrica e georreferenciada, e uma fonte independente de profundidade que mantém a otimização honesta. Com os blocos de construção do gsplat (`rasterization`, `DefaultStrategy` e `export_splats`), o pipeline inteiro cabe em algumas centenas de linhas de PyTorch: recentralize e reduza o escaneamento, construa Gaussianas a partir dele, projete-o em cada câmera para supervisão de profundidade, treine, exporte um PLY padrão e inspecione o resultado no Open3D ao lado dos pontos originais. Quando o rasterizador LiDAR do branch `main` do gsplat chegar a uma release, o próximo passo será substituir os mapas de profundidade projetados pela renderização dos próprios feixes do sensor. As etapas de inicialização e exportação deste tutorial continuam as mesmas.

## Referências

- [Repositório do gsplat](https://github.com/nerfstudio-project/gsplat)
- [Documentação do gsplat](https://docs.gsplat.studio/)
- [Releases do gsplat](https://github.com/nerfstudio-project/gsplat/releases)
- [Exemplo simple_trainer.py do gsplat](https://github.com/nerfstudio-project/gsplat/blob/main/examples/simple_trainer.py)
- [SplatAD: Real-Time Lidar and Camera Rendering with 3D Gaussian Splatting for Autonomous Driving](https://arxiv.org/abs/2411.16816)
- [Documentação do laspy](https://laspy.readthedocs.io/)
- [3D Gaussian Splatting no Open3D (tutorial oficial)](https://www.open3d.org/docs/latest/tutorial/visualization/gaussian_splatting.html)
