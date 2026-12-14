---
author: Obed Macallums
pubDatetime: 2026-12-08T01:33:46Z
title: "Entrenamiento de Gaussian Splats a partir de LiDAR con gsplat"
featured: false
draft: false
tags:
  - gaussian-splatting
  - lidar
  - 3d
  - pytorch
  - point-cloud
description: "Inicializa Gaussian splats 3D a partir de una nube de puntos LiDAR coloreada y entrénalos con gsplat. Carga y recentra un archivo LAS/LAZ, construye gaussianas a partir de los puntos, supervisa el entrenamiento con fotos y profundidad LiDAR proyectada, exporta un PLY gaussiano estándar y renderiza el resultado en Open3D. También cubre el nuevo trabajo de rasterización LiDAR en la rama main de gsplat."
translationOf: "gsplat-lidar-gaussian-splats"
sourceHash: "c7b1bd90e1f39c7cd072a0829b40ea005c6db5afac6db786d1f8f0361269b1c3"
translatedAt: "2026-12-14T23:10:44.131Z"
---

La mayoría de los pipelines de 3D Gaussian Splatting parten de la nube de puntos dispersa que produce COLMAP. Si ya tienes un **escaneo LiDAR** del sitio, tienes algo mucho mejor: millones de puntos con precisión métrica en un sistema de coordenadas conocido. En este tutorial usamos ese escaneo como punto de partida para una escena de Gaussian splats. La entrenamos con [gsplat](https://github.com/nerfstudio-project/gsplat), una biblioteca CUDA para rasterización de gaussianas del equipo de Nerfstudio, y la supervisamos tanto con fotos como con profundidad LiDAR. Al final exportamos un PLY gaussiano estándar y lo abrimos en Open3D.

## Tabla de contenidos

## ¿Por qué inicializar los splats a partir de LiDAR?

En [Gaussian Splatting vs. Traditional Photogrammetry](/posts/gaussian-splatting-vs-traditional-photogrammetry/) vimos que 3DGS optimiza un conjunto de gaussianas anisotrópicas, partiendo de una nube de puntos inicial. El origen de esa nube de puntos importa mucho:

- **Geometría**: los puntos de SfM son dispersos y se agrupan alrededor de las zonas con textura. LiDAR cubre igual de bien muros blancos, calles y sombras, así que hay que crear menos gaussianas desde cero durante la densificación.
- **Escala**: una reconstrucción de COLMAP tiene una escala y una orientación arbitrarias. Un escaneo LiDAR es métrico y está georreferenciado, así que la escena entrenada hereda unidades del mundo real.
- **Supervisión de profundidad**: el mismo escaneo se puede proyectar en cada cámara para producir mapas de profundidad dispersos. Luego, una pérdida de profundidad evita que el optimizador "pinte" el fondo sobre floaters frente a las cámaras.

La contrapartida es que necesitas **poses de cámara en el mismo sistema de coordenadas que el escaneo**. Los sistemas de mobile mapping y las mochilas con un rig de cámaras calibrado las proporcionan directamente. De lo contrario, primero tienes que alinear una reconstrucción fotogramétrica con el escaneo, por ejemplo con las técnicas de [Point Cloud Registration with Open3D](/posts/point-cloud-registration-open3d/).

## Qué ofrece gsplat

gsplat es una biblioteca, no una aplicación. Sus principales componentes son:

- `gsplat.rasterization`: un rasterizador diferenciable. Recibe las medias, cuaterniones, escalas, opacidades y colores (o coeficientes SH) de las gaussianas, además de las matrices de cámara, y devuelve imágenes renderizadas, alphas y un diccionario `meta`.
- `gsplat.DefaultStrategy`: el control adaptativo de densidad del paper original de 3DGS (clonar, dividir, podar y reiniciar opacidad), empaquetado como hooks que llamas alrededor de `backward()`.
- `gsplat.export_splats`: escribe los parámetros entrenados en un archivo PLY gaussiano (o `.splat` / PLY comprimido).

El repositorio también incluye un `simple_trainer.py` completo para datasets de COLMAP. Aquí, en cambio, escribimos a mano un loop de entrenamiento compacto, porque así es fácil conectar una nube de puntos LiDAR y una pérdida de profundidad LiDAR.

### Una nota sobre la nueva rasterización LiDAR

En marzo de 2026, la rama `main` de gsplat incorporó **rasterización LiDAR**: modelos de sensores LiDAR giratorios, renderizado mediante `eval3d` y salidas de profundidad o distancia de impacto, con un extra opcional que se instala con `pip install "gsplat[lidar]"`. Esto permite renderizar la escena de splats _tal como la vería un sensor LiDAR_ y entrenar directamente contra los retornos LiDAR crudos, que es lo que necesitan simuladores de conducción como SplatAD.

Al momento de escribir esto, este trabajo está **solo en `main`**. La última versión en PyPI sigue siendo la 1.5.3, y la API de LiDAR todavía está cambiando. Por eso, este tutorial usa el rasterizador de cámara estable y usa el escaneo LiDAR para **inicialización y supervisión de profundidad proyectada**. Ese enfoque funciona con el paquete publicado y con cualquier escaneo que tenga fotos registradas.

## Requisitos e instalación

Necesitas una GPU NVIDIA con CUDA y una build de PyTorch que coincida con tu toolkit de CUDA. Instala primero PyTorch, siguiendo el selector de pytorch.org, y luego el resto:

```bash
python -m venv .venv
source .venv/bin/activate
# Instala primero PyTorch para tu versión de CUDA, luego:
pip install gsplat "laspy[lazrs]" numpy scipy pillow torchmetrics "open3d>=0.20"
```

El paquete de gsplat en PyPI compila sus kernels CUDA la primera vez que los importas, lo que puede tardar unos minutos. En el README de gsplat se listan wheels precompilados para algunas combinaciones de Python, PyTorch y CUDA.

Verifica la instalación:

```python
import gsplat
import torch

print("gsplat", gsplat.__version__)
print("CUDA available:", torch.cuda.is_available())
device = torch.device("cuda")
```

## Preparación de los datos de entrada

El tutorial supone la siguiente estructura:

```text
data/
├── scan.laz          # nube de puntos LiDAR coloreada
├── cameras.json      # intrínsecos y poses en el CRS del escaneo
└── images/
    ├── 0000.jpg
    ├── 0001.jpg
    └── ...
```

No existe un estándar único para las poses de cámara que vienen de sistemas de mapeo, así que usamos un formato JSON mínimo. Cada frame guarda una matriz intrínseca pinhole (para imágenes **sin distorsión**) y una matriz **camera-to-world** de 4×4 en la convención de OpenCV (x a la derecha, y hacia abajo, z hacia adelante), con la traslación en el mismo CRS que el archivo LAS:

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

Si tus poses vienen de COLMAP o Nerfstudio (convención OpenGL), conviértelas a este formato antes de empezar.

## Carga y recentrado del escaneo LiDAR

Leemos el escaneo con `laspy`, como en [Introduction to .LAS and .LAZ Point Cloud Formats](/posts/las-laz-format/). Las coordenadas proyectadas como UTM tienen valores de cientos de miles o millones de metros. En `float32`, que es lo que usa la GPU, el espaciado entre valores representables es de unos 3 cm a 300,000 m y de 0.5 m a 6,000,000 m, así que primero **restamos un offset en float64** y trabajamos en coordenadas locales:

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

offset = xyz.mean(axis=0)  # float64, guárdalo para volver al CRS
points_local = (xyz - offset).astype(np.float32)

dims = set(las.point_format.dimension_names)
if {"red", "green", "blue"} <= dims:
    rgb = np.column_stack([las.red, las.green, las.blue]).astype(np.float32)
    # LAS guarda color de 16 bits, pero algunos escritores solo usan el rango 0-255
    rgb /= 65535.0 if rgb.max() > 255 else 255.0
else:
    # Sin color: empezar desde gris, las fotos lo corregirán
    rgb = np.full((len(xyz), 3), 0.5, dtype=np.float32)

print(f"{len(points_local):,} points, offset = {offset}")
```

### Submuestreo por vóxeles

Un escaneo denso puede tener decenas de millones de puntos, muchos más de los que quieres como gaussianas iniciales. Una grilla de vóxeles conserva un punto promediado por celda. Aquí está implementada en NumPy puro, usando `np.bincount` para promediar los puntos y colores de cada vóxel:

```python
def voxel_downsample(points, colors, voxel_size):
    keys = np.floor(points / voxel_size).astype(np.int64)
    _, inverse, counts = np.unique(
        keys, axis=0, return_inverse=True, return_counts=True
    )
    inverse = inverse.reshape(-1)  # NumPy 2 puede devolver un arreglo 2D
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

Un vóxel de 5 cm es un punto de partida razonable para escenas a escala de edificio. Para objetos pequeños usa un vóxel más pequeño, y para áreas exteriores grandes uno más grande. El objetivo es tener entre unos cientos de miles y un par de millones de gaussianas iniciales.

## Carga de cámaras e imágenes

Cada pose de cámara se lleva al mismo marco local restando el offset del centro de la cámara, de nuevo en float64. gsplat espera matrices **world-to-camera** (`viewmats`), así que invertimos la pose. Opcionalmente, las imágenes se reducen de tamaño, y los intrínsecos se escalan junto con ellas:

```python
import torch
from PIL import Image

DOWNSCALE = 2  # 1 = resolución completa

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

# Reservar una de cada 8 imágenes para evaluación
test_ids = list(range(0, len(cameras), 8))
train_ids = [i for i in range(len(cameras)) if i not in test_ids]

centers = np.stack([c["center"] for c in cameras])
scene_scale = float(np.linalg.norm(centers - centers.mean(axis=0), axis=1).max() * 1.1)
print(f"{len(train_ids)} train / {len(test_ids)} test views, scene_scale={scene_scale:.2f}")
```

`scene_scale` sigue la heurística de `simple_trainer.py` de gsplat, que toma el radio de las posiciones de las cámaras. Escala la tasa de aprendizaje de las medias y los umbrales de tamaño 3D de la estrategia de densificación.

## Proyección de LiDAR en mapas de profundidad dispersos

Para la pérdida de profundidad, proyectamos el escaneo en cada cámara de entrenamiento. Cada punto se transforma a coordenadas de cámara, se proyecta con `K` y se escribe en su píxel. Cuando varios puntos caen en el mismo píxel, `scatter_reduce` con `"amin"` conserva el más cercano (un z-buffer simple):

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
    depth[torch.isinf(depth)] = 0.0  # 0 = sin medición LiDAR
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

Proyectamos el escaneo a resolución completa en lugar del submuestreado, para que los mapas de profundidad sean lo más densos posible. Ten en cuenta que este z-buffer funciona por píxel. Donde el escaneo proyectado es disperso, un punto lejano puede verse a través de un hueco entre puntos cercanos, así que algunas muestras de profundidad son incorrectas en los bordes de oclusión. Una pérdida L1 robusta con un peso pequeño tolera bien esto.

## Inicialización de gaussianas a partir de la nube de puntos

Ahora convertimos los puntos submuestreados en parámetros gaussianos entrenables. Seguimos las convenciones del trainer de gsplat, porque `DefaultStrategy` y `export_splats` dependen de ellas:

- `means`: las posiciones de los puntos.
- `scales`: guardadas en **espacio logarítmico**. La escala inicial de cada gaussiana es la distancia RMS a sus tres vecinos más cercanos, de modo que las gaussianas vecinas se superponen ligeramente.
- `quats`: cuaterniones aleatorios. El rasterizador no requiere que estén normalizados.
- `opacities`: guardadas como **logits**, inicializadas en 0.1.
- `sh0` y `shN`: armónicos esféricos. El término DC viene del color LiDAR, y los términos de orden superior empiezan en cero.

```python
from scipy.spatial import cKDTree

SH_DEGREE = 3
SH_C0 = 0.28209479177387814  # constante de la base SH de orden cero


def rgb_to_sh(rgb):
    return (rgb - 0.5) / SH_C0


tree = cKDTree(init_points)
knn_dists, _ = tree.query(init_points, k=4)  # el primer vecino es el propio punto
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

`DefaultStrategy` clona, divide y poda gaussianas **reemplazando** los tensores de `params` y el estado correspondiente del optimizador. Por eso espera un optimizador por parámetro, cada uno con exactamente un grupo de parámetros y las mismas claves que `params`. Las tasas de aprendizaje son las predeterminadas de `simple_trainer.py`, y la tasa de aprendizaje de las medias se multiplica por `scene_scale`:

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

## Renderizado con gsplat

La función de renderizado convierte los parámetros guardados en lo que espera `rasterization`: escalas reales (`exp`), opacidades en `[0, 1]` (`sigmoid`) y coeficientes SH con forma `[N, K, 3]`. Con `render_mode="RGB+ED"`, la salida tiene cuatro canales: RGB y la **profundidad esperada**, que se normaliza por el alpha acumulado. Esa es la profundidad z en el espacio de la cámara, la misma magnitud que nuestros mapas de profundidad LiDAR.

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

Aquí pasamos `packed=False` y debemos pasar el mismo valor a la estrategia más adelante, porque la forma de los resultados intermedios en `info` depende de ello.

## El loop de entrenamiento

La pérdida combina tres términos:

1. **L1** entre la imagen renderizada y la real.
2. **D-SSIM** (`1 - SSIM`), con un peso de 0.2 como en el paper original de 3DGS. Usamos `torchmetrics` para el SSIM.
3. **L1 de profundidad LiDAR**, evaluada solo en los píxeles con medición LiDAR y dividida por `scene_scale` para que sea adimensional.

Los hooks de control de densidad envuelven el backward pass. `step_pre_backward` llama a `retain_grad()` sobre las medias 2D en `info`, para que sus gradientes se puedan acumular. `step_post_backward` lee esos gradientes y decide qué gaussianas clonar, dividir o podar:

```python
import random

from torchmetrics.image import StructuralSimilarityIndexMeasure

MAX_STEPS = 30_000
SSIM_LAMBDA = 0.2
DEPTH_LAMBDA = 0.1
SH_DEGREE_INTERVAL = 1000  # activar una banda SH más cada N pasos

ssim = StructuralSimilarityIndexMeasure(data_range=1.0).to(device)

strategy = DefaultStrategy(refine_stop_iter=15_000, verbose=True)
strategy.check_sanity(params, optimizers)
strategy_state = strategy.initialize_state(scene_scale=scene_scale)

# La tasa de aprendizaje de las medias decae al 1% de su valor inicial, como en simple_trainer.py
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

Algunas notas sobre este loop:

- El orden importa. Los optimizadores dan su paso **antes** de `step_post_backward`, que es el mismo orden que en el trainer de gsplat, así la estrategia ve los parámetros actualizados y puede redimensionar el estado de su optimizador.
- El scheduler sigue funcionando después de la densificación, porque la estrategia intercambia los tensores **dentro** de los optimizadores existentes en lugar de crear optimizadores nuevos.
- `DefaultStrategy` refina entre los pasos 500 y 15,000 de forma predeterminada. Fijamos `refine_stop_iter` explícitamente para que sea fácil acortarlo en experimentos rápidos. Si bajas `MAX_STEPS`, bájalo también.
- Con un escaneo LiDAR de exteriores, el número de gaussianas puede crecer rápido. Si te quedas sin memoria de GPU, aumenta `VOXEL_SIZE`, usa `DOWNSCALE = 4` o sube `grow_grad2d` en `DefaultStrategy`.

### Evaluación en vistas reservadas

El PSNR en las vistas que dejamos fuera del entrenamiento te dice si la escena generaliza o si solo memorizó las fotos de entrenamiento:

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

Un experimento útil es entrenar la misma escena dos veces, una con `DEPTH_LAMBDA = 0.0` y otra con supervisión de profundidad, y comparar el PSNR de prueba y la cantidad de floaters. La supervisión de profundidad suele ayudar más cuando las cámaras solo cubren la escena desde un corredor estrecho, como con cámaras montadas en vehículos, donde la pérdida fotométrica por sí sola deja la profundidad ambigua.

## Exportación de un PLY gaussiano

`export_splats` escribe los parámetros con la estructura de la implementación de referencia de 3DGS: `x, y, z`, `f_dc_*`, `f_rest_*`, `opacity`, `scale_*` y `rot_*`. Espera los **valores crudos guardados**, es decir, escalas logarítmicas y opacidades en logits, que es exactamente lo que hay en `params`. Normalizamos los cuaterniones antes de escribir, porque muchos visores asumen cuaterniones unitarios:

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

# La escena está en coordenadas locales: guarda el offset para georreferenciarla
with open(OUT_DIR / "offset.json", "w") as fh:
    json.dump({"offset": offset.tolist()}, fh)
```

El PLY se guarda en float32 y en coordenadas **locales**, por las mismas razones de precisión que vimos antes. Guarda `offset.json` junto a él. Para volver a ubicar los splats en el CRS del LiDAR, suma el offset en un software que trabaje en doble precisión, o como una traslación en el nodo de la escena en tu visor.

`export_splats` también admite `format="splat"` y `format="ply_compressed"`. Ten en cuenta que `.splat` descarta los coeficientes SH de orden superior.

## Visualización del resultado en Open3D

Como se mostró en [Rendering 3D Gaussian Splats in Open3D 0.20](/posts/open3d-gaussian-splat-rendering/), Open3D 0.20 puede renderizar archivos PLY gaussianos directamente. Podemos mostrar los splats entrenados junto al escaneo LiDAR original, ambos en el mismo marco local:

```python
import open3d as o3d

splats = o3d.t.io.read_point_cloud(str(OUT_DIR / "splats.ply"))
print("Trained splats:", len(splats.point.positions))

splat_mat = o3d.visualization.rendering.MaterialRecord()
splat_mat.shader = "gaussianSplat"

# Mostrar el escaneo junto a los splats, desplazado en x por el ancho de la escena
# más un espacio de 2 m para que no se superpongan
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

Como la escena es métrica y Z-up (como la mayoría de los CRS de LiDAR), no hace falta un giro de 180°, a diferencia de las escenas entrenadas a partir de poses de COLMAP. Si la navegación de la cámara se siente extraña, recuerda que el vector "up" predeterminado de Open3D es +Y.

## Consejos prácticos

- **Verifica primero la alineación.** Antes de entrenar, superpone la profundidad LiDAR proyectada sobre algunas imágenes. Si los bordes no coinciden, el problema está en las poses, los intrínsecos o la sincronización temporal, y ninguna cantidad de entrenamiento lo va a arreglar.
- **Limpia el escaneo.** Elimina los objetos en movimiento (peatones, autos) y el ruido antes de la inicialización. Los códigos de clasificación son útiles aquí: por ejemplo, conserva solo las clases de suelo, edificios y vegetación con un pipeline de PDAL, como se muestra en [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/).
- **Corrige la distorsión de las imágenes.** El modelo pinhole de arriba supone imágenes sin distorsión. gsplat también admite modelos de cámara con distorsión mediante 3DGUT (`with_ut=True` y los argumentos de coeficientes de distorsión de `rasterization`), pero corregir la distorsión de antemano es más simple.
- **Cuidado con el cielo.** LiDAR no tiene retornos del cielo, así que la supervisión de profundidad no lo restringe. Las gaussianas grandes de fondo o una máscara de cielo son soluciones comunes.
- **Empieza en pequeño.** Entrena sobre un área recortada y con `DOWNSCALE = 4` durante unos miles de pasos para verificar todo el pipeline antes de lanzar una ejecución completa de 30k pasos.

## Conclusión

Un escaneo LiDAR es un excelente punto de partida para Gaussian splatting. Proporciona una inicialización densa, métrica y georreferenciada, y una fuente independiente de profundidad que mantiene honesta la optimización. Con los componentes de gsplat (`rasterization`, `DefaultStrategy` y `export_splats`), todo el pipeline cabe en unos cientos de líneas de PyTorch: recentrar y submuestrear el escaneo, construir gaussianas a partir de él, proyectarlo en cada cámara para la supervisión de profundidad, entrenar, exportar un PLY estándar e inspeccionar el resultado en Open3D junto a los puntos originales. Cuando el rasterizador LiDAR de la rama `main` de gsplat llegue a una versión publicada, el siguiente paso será reemplazar los mapas de profundidad proyectados por el renderizado de los propios haces del sensor. Los pasos de inicialización y exportación de este tutorial siguen siendo los mismos.

## Referencias

- [Repositorio de gsplat](https://github.com/nerfstudio-project/gsplat)
- [Documentación de gsplat](https://docs.gsplat.studio/)
- [Versiones de gsplat](https://github.com/nerfstudio-project/gsplat/releases)
- [Ejemplo simple_trainer.py de gsplat](https://github.com/nerfstudio-project/gsplat/blob/main/examples/simple_trainer.py)
- [SplatAD: Real-Time Lidar and Camera Rendering with 3D Gaussian Splatting for Autonomous Driving](https://arxiv.org/abs/2411.16816)
- [Documentación de laspy](https://laspy.readthedocs.io/)
- [3D Gaussian Splatting en Open3D (tutorial oficial)](https://www.open3d.org/docs/latest/tutorial/visualization/gaussian_splatting.html)
