---
author: Obed Macallums
pubDatetime: 2026-12-15T14:58:32Z
title: "Reconstrucción 3D feed-forward con Depth Anything 3: de fotos a nubes de puntos"
featured: false
draft: false
tags:
  - 3d
  - point-clouds
  - deep-learning
  - pytorch
  - photogrammetry
description: "Ejecuta Depth Anything 3 sobre un conjunto de fotos para obtener mapas de profundidad, poses de cámara y una nube de puntos fusionada en una sola pasada hacia adelante. Exporta el resultado a PLY con Open3D y luego alinéalo con un escaneo LiDAR para medir su error y ver cómo se compara con la fotogrametría."
translationOf: "depth-anything-3-photos-to-point-clouds"
sourceHash: "80443e98447efe2b95ee7cf65a90750edba39896e6bf87f56e31d6c70aae736b"
translatedAt: "2026-12-15T16:24:27.908Z"
---

Durante décadas, convertir fotos en 3D significaba ejecutar **Structure from Motion (SfM)** y **Multi-View Stereo (MVS)**: detectar características, emparejarlas, triangular, hacer el ajuste de haces (bundle adjustment) y luego densificar. Una nueva familia de modelos **feed-forward** se salta la mayor parte de eso. Le das a un transformer un conjunto de imágenes y una sola pasada hacia adelante devuelve mapas de profundidad y poses de cámara para cada vista. **Depth Anything 3 (DA3)**, de ByteDance Seed, es uno de los más potentes de estos modelos. En este tutorial ejecutamos DA3 sobre un conjunto de fotos, fusionamos sus salidas en una nube de puntos con color, la exportamos a PLY y la alineamos con un escaneo LiDAR para ver qué tan precisa es realmente.

## Tabla de contenidos

## ¿Qué es la reconstrucción feed-forward?

El pipeline clásico, que cubrimos en [Gaussian Splatting vs. fotogrametría tradicional](/posts/gaussian-splatting-vs-traditional-photogrammetry/), es iterativo y depende mucho de la optimización. Cada etapa depende de la anterior: si el emparejamiento de características falla en una pared blanca o en una ventana reflectante, las cámaras de esas vistas nunca se registran y todo lo que viene después se ve afectado.

Los modelos feed-forward aprenden todo el mapeo de píxeles a geometría. Modelos como VGGT y DA3 reciben N imágenes a la vez y predicen, para cada vista:

- un **mapa de profundidad** (la distancia a lo largo del eje de visión de la cámara para cada píxel),
- un **mapa de confianza** para esa profundidad,
- los **parámetros extrínsecos** (pose) e **intrínsecos** (distancia focal y punto principal) de la cámara.

Como los mapas de profundidad y las poses se predicen de forma conjunta, son coherentes entre sí. Puedes retroproyectar cada píxel a un sistema de referencia común del mundo y obtener directamente una nube de puntos densa, sin etapa de MVS. Una escena que toma una hora en un pipeline clásico se puede procesar en segundos en una GPU.

La contrapartida es que confías en la estimación de una red neuronal en lugar de en una solución geométrica. Por eso la segunda mitad de este artículo mide el resultado contra LiDAR.

## Cómo funciona Depth Anything 3

El [artículo de DA3](https://arxiv.org/abs/2511.10647) plantea dos decisiones de diseño:

- **Un transformer simple es suficiente.** El backbone es un vision transformer estándar al estilo DINOv2, sin ninguna arquitectura 3D especial. Los tokens de todas las vistas se atienden entre sí, de modo que el modelo puede razonar a través de las imágenes.
- **Un único objetivo de profundidad y rayo.** En lugar de entrenar muchas cabezas separadas (mapas de puntos, poses, profundidad, etc.), DA3 predice la profundidad más un rayo por píxel. Las poses de cámara se pueden derivar de estos rayos o de una cabeza de cámara ligera.

Los autores reportan que DA3 supera a VGGT en benchmarks de pose de cámara y geometría multivista, y supera a Depth Anything 2 en profundidad monocular. Esos son los números de los autores; más adelante haremos nuestra propia verificación a pequeña escala.

### Cómo elegir un modelo

El repositorio publica varios checkpoints en Hugging Face. Los que importan para la reconstrucción multivista son:

| Modelo | Parámetros | Escala de salida | Licencia |
| --- | --- | --- | --- |
| `DA3NESTED-GIANT-LARGE-1.1` | 1.40B | Métrica (metros) | CC BY-NC 4.0 |
| `DA3-GIANT-1.1` | 1.15B | Relativa | CC BY-NC 4.0 |
| `DA3-LARGE-1.1` | 0.35B | Relativa | CC BY-NC 4.0 |
| `DA3-BASE` | 0.12B | Relativa | Apache 2.0 |
| `DA3-SMALL` | 0.08B | Relativa | Apache 2.0 |

El modelo **nested** ejecuta dos redes: el modelo giant de vistas arbitrarias predice la profundidad y las poses, y un modelo monocular de profundidad métrica aporta la escala. Ambos se alinean con un ajuste por mínimos cuadrados, así que los mapas de profundidad y las traslaciones de cámara salen en **metros**. Los demás modelos de vistas arbitrarias devuelven la geometría salvo un factor de escala desconocido, como una reconstrucción SfM clásica sin puntos de control en tierra.

Los checkpoints `-1.1` son versiones reentrenadas; el README los recomienda sobre los originales. Fíjate en las licencias: los modelos giant y large son de uso **no comercial**. Si necesitas un modelo apto para uso comercial, usa `DA3-BASE` o `DA3-SMALL` y corrige la escala por tu cuenta (por ejemplo, con la alineación con LiDAR que se muestra más abajo).

## Instalación

DA3 se instala desde su repositorio de GitHub. Su `pyproject.toml` declara `requires-python = ">=3.9, <=3.13"` (pip rechaza 3.13.1 y posteriores, así que de 3.9 a 3.12 es el rango seguro) y fija `numpy<2`, así que crea un entorno nuevo:

```bash
python3.12 -m venv .venv
source .venv/bin/activate

pip install "torch>=2" torchvision xformers
git clone https://github.com/ByteDance-Seed/Depth-Anything-3.git
cd Depth-Anything-3
pip install -e .
cd ..

# For reading LiDAR files later (lazrs adds LAZ support)
pip install "laspy[lazrs]"
```

El paquete ya depende de `open3d`, `trimesh` y `huggingface_hub`, así que esos se instalan junto con él. Necesitas una GPU con CUDA: el modelo se ejecuta bajo `torch.autocast` con bfloat16 o float16, y los checkpoints giant son grandes. Los pesos del modelo se descargan de Hugging Face la primera vez que se usan.

## Cómo ejecutar Depth Anything 3 sobre un conjunto de fotos

Reúne de 10 a 50 fotos superpuestas de una escena, como lo harías para fotogrametría: camina alrededor del objeto o a lo largo de una fachada y mantén un buen traslape entre tomas consecutivas. Ponlas en una carpeta y carga el modelo:

```python
import glob
import os

import numpy as np
import torch
from depth_anything_3.api import DepthAnything3

PHOTO_DIR = "data/facade_photos"
image_paths = sorted(glob.glob(os.path.join(PHOTO_DIR, "*.jpg")))
print(f"Found {len(image_paths)} images")

device = torch.device("cuda")
model = DepthAnything3.from_pretrained("depth-anything/DA3NESTED-GIANT-LARGE-1.1")
model = model.to(device=device)

prediction = model.inference(
    image_paths,
    process_res=504,
    process_res_method="upper_bound_resize",
    use_ray_pose=True,
    ref_view_strategy="saddle_balanced",
)
```

Vale la pena entender algunos parámetros:

- `process_res=504` (el valor predeterminado): las imágenes se redimensionan para que su lado **más largo** mida unos 504 píxeles, redondeado a un múltiplo de 14 (el tamaño de parche del ViT). Los mapas de profundidad salen a esta resolución, no a la resolución completa de tu cámara. Aumentarlo produce nubes más densas a costa de memoria de GPU.
- `use_ray_pose=True`: deriva las poses de cámara a partir de la cabeza de rayos en lugar del decodificador de cámara. El README lo describe como un poco más lento pero más preciso; el valor predeterminado es `False`.
- `ref_view_strategy`: DA3 elige una vista como sistema de referencia. `"saddle_balanced"` es el valor predeterminado; la documentación sugiere `"middle"` para secuencias de video.

`inference` también acepta imágenes PIL o arreglos de NumPy en lugar de rutas.

### Inspección de la predicción

La llamada devuelve una dataclass `Prediction` con arreglos de NumPy:

```python
print("images:     ", prediction.processed_images.shape)  # (N, H, W, 3) uint8
print("depth:      ", prediction.depth.shape)             # (N, H, W) float32
print("confidence: ", prediction.conf.shape)              # (N, H, W)
print("extrinsics: ", prediction.extrinsics.shape)        # (N, 3, 4) world-to-camera
print("intrinsics: ", prediction.intrinsics.shape)        # (N, 3, 3)
print("metric:     ", bool(prediction.is_metric))
print("scale:      ", prediction.scale_factor)
```

Dos detalles importan para el siguiente paso:

1. **Los extrínsecos son de mundo a cámara** (convención de OpenCV/COLMAP) y se almacenan como matrices de 3×4. Para llevar puntos del espacio de la cámara al espacio del mundo necesitas la inversa.
2. **Los intrínsecos corresponden a la resolución procesada**, así que coinciden píxel a píxel con los mapas de profundidad. Usa `processed_images` para los colores, no tus archivos originales.

`processed_images` es la entrada redimensionada con la normalización de ImageNet revertida, como RGB en `uint8`.

## Cómo fusionar mapas de profundidad en una nube de puntos

La retroproyección usa las mismas matemáticas que usarías con cualquier cámara de profundidad. Para un píxel `(u, v)` con profundidad `d`, el punto en el espacio de la cámara es `d * K⁻¹ [u, v, 1]ᵀ`, y el punto en el espacio del mundo es ese punto transformado por la matriz de cámara a mundo.

También filtramos por confianza. La cabeza de profundidad de DA3 produce la confianza con una activación `exp(x) + 1`, así que los valores siempre son mayores que 1.0. En el modelo nested, a los píxeles de cielo se les asigna una profundidad lejana con confianza exactamente 1.0, el valor más bajo posible, por lo que un umbral estricto con `>` también elimina el cielo.

```python
def to_homogeneous(ext):
    """Turn a (3, 4) world-to-camera matrix into a (4, 4) one."""
    if ext.shape == (4, 4):
        return ext.astype(np.float64)
    out = np.eye(4, dtype=np.float64)
    out[:3, :4] = ext
    return out


def fuse_depth_maps(prediction, conf_percentile=40.0, max_depth=None):
    """Back-project every view into one colored point cloud in world space."""
    depth = prediction.depth
    conf = prediction.conf
    images = prediction.processed_images
    n_views, height, width = depth.shape

    # One global threshold: drop the least confident pixels of the whole set
    conf_thr = np.percentile(conf, conf_percentile)

    us, vs = np.meshgrid(np.arange(width), np.arange(height))
    pixels = np.stack([us, vs, np.ones_like(us)], axis=-1).reshape(-1, 3).astype(np.float64)

    all_points, all_colors = [], []
    for i in range(n_views):
        d = depth[i].reshape(-1).astype(np.float64)
        valid = np.isfinite(d) & (d > 0) & (conf[i].reshape(-1) > conf_thr)
        if max_depth is not None:
            valid &= d < max_depth
        if not np.any(valid):
            continue

        k_inv = np.linalg.inv(prediction.intrinsics[i].astype(np.float64))
        rays = pixels[valid] @ k_inv.T          # (M, 3) rays with z = 1
        cam_points = rays * d[valid, None]       # (M, 3) camera space

        cam_to_world = np.linalg.inv(to_homogeneous(prediction.extrinsics[i]))
        world_points = cam_points @ cam_to_world[:3, :3].T + cam_to_world[:3, 3]

        all_points.append(world_points)
        all_colors.append(images[i].reshape(-1, 3)[valid])

    return np.concatenate(all_points), np.concatenate(all_colors)


points, colors = fuse_depth_maps(prediction, conf_percentile=40.0, max_depth=80.0)
print(f"Fused {len(points):,} points")
```

`conf_percentile=40.0` coincide con el valor predeterminado que usa el exportador GLB de DA3 (`conf_thresh_percentile`). `max_depth` es una red de seguridad para el fondo: con el modelo nested está en metros, así que 80 m descarta todo lo que esté muy por detrás de un edificio. Con un modelo de escala relativa, déjalo como `None` o elige un valor después de revisar `prediction.depth`.

Ninguno de los arreglos de entrada se modifica: `reshape` devuelve vistas y la indexación booleana crea copias, así que puedes volver a llamar a `fuse_depth_maps` con otros umbrales sobre la misma `prediction`.

## Exportación a PLY con Open3D

Cada vista aporta puntos a las mismas superficies, así que la nube fusionada es redundante y un poco ruidosa donde las vistas no coinciden. Un submuestreo por vóxeles y un filtro estadístico de valores atípicos la limpian antes de guardarla como [archivo PLY](/posts/ply-format/):

```python
import open3d as o3d

pcd = o3d.geometry.PointCloud()
pcd.points = o3d.utility.Vector3dVector(points)
pcd.colors = o3d.utility.Vector3dVector(colors.astype(np.float64) / 255.0)

pcd = pcd.voxel_down_sample(voxel_size=0.02)  # 2 cm, since the nested model is metric
pcd, kept_idx = pcd.remove_statistical_outlier(nb_neighbors=20, std_ratio=2.0)
print(f"After cleanup: {len(pcd.points):,} points")

o3d.io.write_point_cloud("da3_scene.ply", pcd)
```

`voxel_down_sample` promedia puntos y colores dentro de cada vóxel, y `remove_statistical_outlier` descarta los puntos cuya distancia media a sus 20 vecinos más cercanos está más de dos desviaciones estándar por encima del promedio. Abre el PLY en CloudCompare, MeshLab o con `o3d.visualization.draw_geometries([pcd])`.

El sistema de referencia del mundo lo define el modelo (anclado a su vista de referencia), no un sistema de coordenadas geográficas. Y apunta hacia abajo y Z hacia adelante, como en OpenCV, así que la escena puede verse de cabeza en visores que asumen Y hacia arriba.

### El atajo de la CLI

Si solo necesitas un vistazo rápido, el comando `da3` hace la inferencia y la exportación en un solo paso. `auto` detecta que la entrada es una carpeta de imágenes:

```bash
da3 auto data/facade_photos \
    --model-dir depth-anything/DA3NESTED-GIANT-LARGE-1.1 \
    --export-format mini_npz-glb \
    --export-dir workspace/facade \
    --use-ray-pose \
    --auto-cleanup
```

Esto escribe `scene.glb` (una nube de puntos con color y los wireframes de las cámaras, rotada a la convención Y hacia arriba de glTF y centrada en la escena) y `exports/mini_npz/results.npz` con los arreglos `depth`, `conf`, `extrinsics` e `intrinsics`. Usa la API de Python cuando quieras controlar el filtrado, como arriba.

### Cuando ya tienes las poses de cámara

Si tienes poses de COLMAP, de un dron RTK o de un sistema de mapeo móvil, DA3 puede usarlas como entrada (profundidad condicionada por pose), lo que según los autores mejora la coherencia de la profundidad. `inference` acepta `extrinsics` (N×4×4, de mundo a cámara) e `intrinsics` (N×3×3, para el tamaño de imagen original; DA3 los reescala junto con las imágenes). Con el valor predeterminado `align_to_input_ext_scale=True`, la profundidad de salida se reescala a las unidades de tus poses. Para un proyecto de COLMAP con carpetas `images/` y `sparse/`, la CLI lo maneja directamente:

```bash
da3 auto data/colmap_project \
    --model-dir depth-anything/DA3-LARGE-1.1 \
    --sparse-subdir 0 \
    --export-dir workspace/colmap_project \
    --auto-cleanup
```

Este es un híbrido útil: deja que un pipeline clásico (o GNSS) aporte las poses y su georreferenciación, y que DA3 aporte la profundidad densa, incluso en las superficies sin textura donde MVS deja huecos.

## Comparación con LiDAR

Una nube de puntos que se ve bien no es necesariamente precisa. Si tienes un escaneo LiDAR de la misma escena (de un escáner terrestre, un dispositivo SLAM portátil o un levantamiento aéreo), puedes medir el error. Primero recorta el LiDAR al área fotografiada, por ejemplo con [PDAL](/posts/pdal-point-clouds/), y luego cárgalo con laspy:

```python
import laspy

LIDAR_PATH = "data/facade_lidar.laz"

las = laspy.read(LIDAR_PATH)
lidar_xyz = las.xyz  # (M, 3) float64, scaled real-world coordinates

# Projected coordinates are large numbers; subtract an offset to keep precision
offset = lidar_xyz.mean(axis=0)
lidar = o3d.geometry.PointCloud()
lidar.points = o3d.utility.Vector3dVector(lidar_xyz - offset)
lidar = lidar.voxel_down_sample(voxel_size=0.02)
print(f"LiDAR: {len(lidar.points):,} points")
```

El [artículo sobre .LAS y .LAZ](/posts/las-laz-format/) explica el formato y los campos de escala y desplazamiento que `las.xyz` aplica por ti.

### Alineación de las dos nubes

La nube de DA3 vive en el sistema de referencia propio del modelo, así que necesitamos una transformación rígida para llevarla sobre el LiDAR. Usamos el enfoque global y luego local de la [guía de registro](/posts/point-cloud-registration-open3d/): características FPFH con RANSAC para una alineación gruesa y luego ICP para refinarla.

El giro está en el ICP final: dejamos que también estime una **escala** (`with_scaling=True`). La escala que encuentra te dice qué tan desviada está la escala métrica de DA3. Un valor de 1.03 significa que DA3 hizo la escena un 3% demasiado pequeña.

```python
reg = o3d.pipelines.registration
VOXEL = 0.10  # coarse voxel for feature matching, in meters


def preprocess_for_features(cloud, voxel):
    down = cloud.voxel_down_sample(voxel)
    down.estimate_normals(o3d.geometry.KDTreeSearchParamHybrid(radius=voxel * 2, max_nn=30))
    fpfh = reg.compute_fpfh_feature(
        down, o3d.geometry.KDTreeSearchParamHybrid(radius=voxel * 5, max_nn=100)
    )
    return down, fpfh


src_down, src_fpfh = preprocess_for_features(pcd, VOXEL)
tgt_down, tgt_fpfh = preprocess_for_features(lidar, VOXEL)

coarse = reg.registration_ransac_based_on_feature_matching(
    src_down,
    tgt_down,
    src_fpfh,
    tgt_fpfh,
    True,  # mutual_filter
    VOXEL * 1.5,
    reg.TransformationEstimationPointToPoint(False),
    3,
    [
        reg.CorrespondenceCheckerBasedOnEdgeLength(0.9),
        reg.CorrespondenceCheckerBasedOnDistance(VOXEL * 1.5),
    ],
    reg.RANSACConvergenceCriteria(100000, 0.999),
)
print(f"RANSAC fitness: {coarse.fitness:.3f}")

fine = reg.registration_icp(
    pcd,
    lidar,
    VOXEL * 0.5,
    coarse.transformation,
    reg.TransformationEstimationPointToPoint(with_scaling=True),
    reg.ICPConvergenceCriteria(max_iteration=100),
)

transform = fine.transformation
residual_scale = np.cbrt(np.linalg.det(transform[:3, :3]))
print(f"ICP fitness: {fine.fitness:.3f}, inlier RMSE: {fine.inlier_rmse:.3f} m")
print(f"Scale correction applied by ICP: {residual_scale:.4f}")
```

El paso de RANSAC asume que ambas nubes tienen aproximadamente la misma escala, y por eso aquí importa el modelo nested métrico. Con un modelo de escala relativa, RANSAC sobre características FPFH normalmente fallará. En ese caso, elige a mano tres o más puntos correspondientes (las esquinas de los edificios funcionan bien) para obtener la transformación inicial y luego ejecuta el mismo ICP con escala.

El registro global entre sensores distintos también es más difícil que entre dos escaneos LiDAR: las densidades difieren y las fotos solo ven las superficies que vio la cámara. Si el fitness de RANSAC es bajo, prueba con un `VOXEL` más grande o recorta ambas nubes de forma más ajustada.

### Medición de la distancia nube a nube

Con las nubes alineadas, calcula la distancia de cada punto de DA3 a su punto LiDAR más cercano y colorea la nube según el error:

```python
pcd.transform(transform)

dist = np.asarray(pcd.compute_point_cloud_distance(lidar))
print(f"Median distance: {np.median(dist):.3f} m")
print(f"90th percentile: {np.percentile(dist, 90):.3f} m")
print(f"Within 5 cm:     {(dist < 0.05).mean():.1%}")

# Blue = close to LiDAR, red = 20 cm or more away
t = np.clip(dist / 0.20, 0.0, 1.0)[:, None]
error_colors = (1.0 - t) * np.array([0.0, 0.3, 1.0]) + t * np.array([1.0, 0.1, 0.0])
error_cloud = o3d.geometry.PointCloud(pcd)
error_cloud.colors = o3d.utility.Vector3dVector(error_colors)

# Put both clouds back into the LiDAR's original coordinate system
error_cloud.translate(offset)
pcd.translate(offset)
o3d.io.write_point_cloud("da3_error_vs_lidar.ply", error_cloud)
o3d.io.write_point_cloud("da3_georeferenced.ply", pcd)
```

`compute_point_cloud_distance` es unilateral: mide qué tan lejos están los puntos de DA3 del LiDAR, no qué parte del LiDAR cubrieron las fotos. Los huecos en la cobertura fotográfica no aparecerán como error, así que también compara las nubes lado a lado.

Lo que puedes esperar depende mucho de la escena. En general, busca:

- **Deriva de escala:** el factor de escala del ICP es una medida directa de qué tan bien adivinó la cabeza métrica el tamaño de la escena.
- **Planos curvados:** las fachadas largas o los pisos que se curvan ligeramente son una falla típica de la profundidad aprendida; aparecen como un degradado de color en la nube de error.
- **Estructuras delgadas y bordes:** los mapas de profundidad son suaves en los bordes de los objetos, lo que crea "píxeles voladores" entre el primer plano y el fondo. El filtro de confianza elimina la mayoría, pero no todos.

## DA3 vs. fotogrametría vs. LiDAR

Esta no es una historia de reemplazo. Cada fuente tiene un lugar claro:

| Criterio | Depth Anything 3 | Fotogrametría SfM + MVS | LiDAR |
| --- | --- | --- | --- |
| Tiempo de procesamiento | Segundos en una GPU | De minutos a horas | Rápido (en el sensor) |
| Entrada | Cualquier conjunto de fotos superpuestas, incluso con pocas vistas | Muchas fotos con mucho traslape | Escáner dedicado |
| Superficies sin textura | Las rellena (conocimiento previo aprendido) | Huecos o ruido | Medidas directamente |
| Escala absoluta | Estimada (modelo nested) o ninguna | Requiere GCPs, GNSS o una barra de escala | Nativa |
| Garantías geométricas | Ninguna; es una predicción | Triangulación con incertidumbre conocida | Medición directa de distancia |
| Resolución de salida | Limitada por `process_res` | Resolución completa de la imagen | Espaciado de puntos del sensor |
| Georreferenciación | Ninguna, salvo que aportes las poses | Con GCPs o GNSS | Con GNSS/INS |

Usa DA3 cuando necesites una reconstrucción rápida y de aspecto completo: vistas previas en campo, robótica, inicialización para [Gaussian Splatting](/posts/gsplat-lidar-gaussian-splats/) o para rellenar huecos en un resultado de MVS. Usa fotogrametría o LiDAR cuando los números se vayan a usar para ingeniería, topografía o mediciones legales. La configuración más interesante es una combinación: LiDAR o GNSS aportan la escala y la georreferenciación, y DA3 agrega geometría densa y color a partir de fotos baratas.

## Consejos prácticos

- **La memoria de GPU crece con el número de vistas.** Todas las vistas se atienden entre sí, así que la memoria y el tiempo crecen rápidamente con N. Para videos largos, el repositorio incluye **DA3-Streaming**, que ejecuta la inferencia en ventanas deslizantes.
- **La resolución es un parámetro ajustable, no un límite fijo.** Prueba `process_res=756` o más cuando tengas memoria suficiente; el detalle de la profundidad mejora y la nube se vuelve más densa.
- **El orden importa en el video.** Para fotogramas secuenciales, `ref_view_strategy="middle"` es lo que recomienda la documentación.
- **Revisa las licencias** antes de usar los checkpoints giant o large en un producto comercial.
- **Conserva el filtro de confianza.** Sin él, la nube fusionada se llena de puntos de baja confianza en las discontinuidades de profundidad.

## Conclusión

Depth Anything 3 convierte una carpeta de fotos en mapas de profundidad, poses de cámara y una nube de puntos métrica en una sola pasada hacia adelante, sin emparejamiento de características ni ajuste de haces. En este tutorial ejecutamos el modelo nested mediante la API de Python, retroproyectamos sus mapas de profundidad con filtrado por confianza, limpiamos y exportamos el resultado a PLY con Open3D, y lo alineamos con un escaneo LiDAR para medir tanto su error de escala como su distancia punto a punto. El patrón es general: trata la reconstrucción feed-forward como una estimación rápida y densa, pero no verificada, y usa LiDAR, puntos de control en tierra o poses conocidas dondequiera que la precisión importe.

## Referencias

- [Depth Anything 3: Recovering the Visual Space from Any Views (arXiv 2511.10647)](https://arxiv.org/abs/2511.10647)
- [Repositorio de Depth Anything 3 en GitHub](https://github.com/ByteDance-Seed/Depth-Anything-3)
- [Documentación de la API de Python de Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/API.md)
- [Documentación de la CLI de Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/CLI.md)
- [Página del proyecto Depth Anything 3](https://depth-anything-3.github.io)
- [LiDAR-VGGT: Cross-Modal Coarse-to-Fine Fusion for Globally Consistent and Metric-Scale Dense Mapping (arXiv 2511.01186)](https://arxiv.org/abs/2511.01186)
- [Documentación de Open3D](https://www.open3d.org/docs/release/)
- [Documentación de laspy](https://laspy.readthedocs.io/)
