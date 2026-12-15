---
author: Obed Macallums
pubDatetime: 2026-11-20T02:21:53Z
title: "Renderizado de Gaussian Splats 3D en Open3D 0.20"
featured: false
draft: false
tags:
  - open3d
  - gaussian-splatting
  - 3d
  - point-cloud
  - python
description: "Una guía práctica sobre el soporte de Gaussian splats añadido en Open3D 0.20. Carga archivos Gaussian PLY, SPLAT y SPZ como nubes de puntos tensoriales, inspecciona sus atributos, transfórmalos y recórtalos de forma segura, renderízalos de forma interactiva y offscreen, y combínalos con mallas y nubes de puntos desde Python."
translationOf: "open3d-gaussian-splat-rendering"
sourceHash: "6734f0485a2563bc3dc249946ba1db5f1dfc0e4c9956d722c6b6736a39516164"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Hasta hace poco, visualizar una escena de **3D Gaussian Splatting** desde Python implicaba usar un visor aparte, un reproductor web o un rasterizador CUDA personalizado. **Open3D 0.20** cambió eso. Su renderizador ahora puede dibujar Gaussian splats en ventanas interactivas y en modo offscreen, en la misma escena que mallas PBR normales y nubes de puntos, y con una oclusión de profundidad correcta entre ellos. Este tutorial cubre ese flujo de trabajo de principio a fin: cargar archivos `.ply`, `.splat` y `.spz`, inspeccionar lo que contienen, transformarlos y recortarlos sin arruinar su apariencia, y renderizar imágenes de color y profundidad para tus propios pipelines.

## Tabla de contenidos

## Novedades de Open3D 0.20

Si leíste [Gaussian Splatting vs. fotogrametría tradicional](/posts/gaussian-splatting-vs-traditional-photogrammetry/), sabes que una escena 3DGS entrenada es simplemente un gran conjunto de gaussianas anisotrópicas. Cada una tiene una posición, una covarianza (escala y rotación), una opacidad y coeficientes de color de armónicos esféricos (SH). Open3D 0.20 trata ese conjunto como una geometría de primera clase:

- **Formatos**: los Gaussian splats se leen en un `PointCloud` tensorial a partir de tres formatos: el **Gaussian PLY** que generan la mayoría de los códigos de entrenamiento, el formato binario **SPLAT** popular en la web y el formato comprimido **SPZ** de Niantic. Los tres terminan con la misma estructura en memoria.
- **Renderizador**: un pipeline de cómputo en GPU proyecta, ordena y compone los splats en la imagen de color. Las mallas de triángulos siguen siendo dibujadas por Filament, y cada splat se ocluye por profundidad frente a ellas.
- **Salida**: se admiten anti-aliasing, salida de profundidad y renderizado offscreen mediante `OffscreenRenderer`.
- **Operaciones geométricas**: `scale`, `rotate`, `translate` y `crop` tienen en cuenta los splats, por lo que mantienen consistentes las covarianzas y el color dependiente de la vista.

Esta versión agrega **solo renderizado**, no entrenamiento. Sigues entrenando las escenas con tu herramienta habitual (la implementación de referencia de 3DGS, gsplat, Nerfstudio, Postshot, etc.) y llevas el resultado a Open3D.

## Requisitos e instalación

Instala Open3D 0.20 o superior desde PyPI:

```bash
python -m venv .venv
source .venv/bin/activate
pip install "open3d>=0.20" numpy matplotlib requests
```

Algunos detalles de la plataforma son importantes para los splats:

- Se publican wheels para **Python 3.10 a 3.14**. Las compilaciones para macOS x86_64 se descontinuaron en esta versión, así que en una Mac necesitas Apple Silicon.
- El renderizado de splats usa **Vulkan en Linux y Windows** y **Metal en macOS**. El renderizador OpenGL no puede dibujar splats, así que necesitas un driver de GPU actualizado con soporte para Vulkan.
- En una computadora Linux o Windows con varias GPU, puedes elegir qué dispositivo Vulkan usa Open3D con las variables estándar del cargador de Vulkan, como `VK_LOADER_DRIVERS_SELECT` o `VK_LOADER_DEVICE_SELECT`. Defínelas antes de iniciar Python.

Verifica la versión instalada:

```python
import open3d as o3d

print(o3d.__version__)  # debería imprimir 0.20.0 o superior
```

## Obtener datos de ejemplo

Puedes usar cualquier escena que hayas entrenado tú mismo. Para seguir el tutorial con datos públicos, Niantic publica ejemplos SPZ en su [repositorio spz](https://github.com/nianticlabs/spz), y el tutorial oficial de Open3D usa algunos de ellos. La siguiente función auxiliar descarga uno en una carpeta local:

```python
from pathlib import Path

import requests

DATA_DIR = Path("splat_data")
DATA_DIR.mkdir(exist_ok=True)

SAMPLES = {
    "hornedlizard.spz": (
        "https://raw.githubusercontent.com/nianticlabs/spz/main/"
        "samples/hornedlizard.spz"
    ),
}


def download(name: str, url: str) -> Path:
    dest = DATA_DIR / name
    if dest.is_file():
        return dest
    with requests.get(url, stream=True, timeout=30) as r:
        r.raise_for_status()
        with open(dest, "wb") as fh:
            for chunk in r.iter_content(chunk_size=1 << 20):
                fh.write(chunk)
    return dest


spz_path = download("hornedlizard.spz", SAMPLES["hornedlizard.spz"])
print(spz_path, spz_path.stat().st_size / 1e6, "MB")
```

El resto del tutorial también usa un archivo Gaussian PLY llamado `scene.ply`. Es el `point_cloud.ply` que la mayoría de los entrenadores de 3DGS escriben al final de la optimización.

## Detectar archivos de splats

La extensión `.ply` es ambigua. Como se explica en [Entendiendo el formato de nube de puntos .PLY](/posts/ply-format/), un archivo PLY puede contener una malla, una nube de puntos simple o, con las propiedades de vértice adecuadas, Gaussian splats. Open3D 0.20 puede inspeccionar un archivo antes de cargarlo e informar qué tipos de geometría contiene:

```python
import open3d as o3d


def describe(path) -> list[str]:
    gtype = o3d.io.read_file_geometry_type(str(path))
    flags = []
    if gtype & o3d.io.CONTAINS_GAUSSIAN_SPLATS:
        flags.append("GAUSSIAN_SPLATS")
    if gtype & o3d.io.CONTAINS_TRIANGLES:
        flags.append("TRIANGLES")
    if gtype & o3d.io.CONTAINS_POINTS:
        flags.append("POINTS")
    if gtype & o3d.io.CONTAINS_LINES:
        flags.append("LINES")
    return flags


for path in ["splat_data/hornedlizard.spz", "scene.ply", "bunny.ply"]:
    print(f"{path:35s} {describe(path)}")
```

Estas banderas son la base de un cargador genérico. Los archivos de splats pasan por el lector de nubes de puntos tensoriales, las mallas por `read_triangle_model`, y todo lo demás se trata como una nube de puntos simple. Construiremos ese cargador más adelante.

## Cargar e inspeccionar Gaussian splats

Los Gaussian splats se cargan con el módulo de IO **tensorial**, `o3d.t.io`, no con el `o3d.io.read_point_cloud` heredado:

```python
pcd = o3d.t.io.read_point_cloud("splat_data/hornedlizard.spz")
print(pcd)
print("Number of splats:", len(pcd.point.positions))
```

Los parámetros de los splats se guardan como atributos de punto con nombre. El tutorial oficial enumera `positions`, `rot`, `scale`, `opacity`, `f_dc` y `f_rest`:

| Atributo    | Significado                                                                     |
| ----------- | ------------------------------------------------------------------------------- |
| `positions` | Centro (media) de cada gaussiana                                                |
| `rot`       | Orientación de cada gaussiana como cuaternión                                   |
| `scale`     | Extensión de la gaussiana a lo largo de sus tres ejes locales                   |
| `opacity`   | Opacidad por splat                                                              |
| `f_dc`      | Coeficientes de armónicos esféricos de grado 0 (el color base)                  |
| `f_rest`    | Coeficientes SH de orden superior que codifican la apariencia dependiente de la vista |

No codifiques de forma fija sus formas ni sus rangos. Imprímelos para el archivo que realmente cargaste:

```python
for key in ["positions", "rot", "scale", "opacity", "f_dc", "f_rest"]:
    if key not in pcd.point:
        print(f"{key:10s} (missing)")
        continue
    arr = pcd.point[key].numpy()
    print(
        f"{key:10s} shape={str(arr.shape):16s} dtype={arr.dtype} "
        f"min={arr.min():.3f} max={arr.max():.3f}"
    )
```

Vale la pena saber dos cosas sobre los formatos:

- **Los archivos SPLAT solo guardan el color base.** No tienen coeficientes SH de orden superior, por lo que no admiten efectos dependientes de la vista como los reflejos especulares. Una escena exportada a `.splat` se ve más "plana" que la misma escena en PLY o SPZ.
- **SPZ está comprimido, pero no sin pérdidas.** Cuantiza los atributos para reducir el tamaño de los archivos aproximadamente en un orden de magnitud en comparación con PLY. Eso es excelente para la distribución, pero conserva el PLY original como copia maestra.

Como una escena de splats es simplemente una nube de puntos tensorial, puedes usar NumPy para análisis rápidos, como calcular los límites de la escena:

```python
import numpy as np

xyz = pcd.point.positions.numpy()
print("Min bound:", xyz.min(axis=0))
print("Max bound:", xyz.max(axis=0))
print("Center:   ", xyz.mean(axis=0))
```

## Renderizar splats de forma interactiva

Para renderizar una nube de puntos tensorial como splats, asígnale un `MaterialRecord` con el shader `gaussianSplat` y pásala a `o3d.visualization.draw` en forma de diccionario:

```python
import open3d as o3d

pcd = o3d.t.io.read_point_cloud("splat_data/hornedlizard.spz")

mat = o3d.visualization.rendering.MaterialRecord()
mat.shader = "gaussianSplat"

o3d.visualization.draw(
    [{"name": "lizard", "geometry": pcd, "material": mat}],
    title="Gaussian splats in Open3D",
    show_ui=True,
    show_skybox=False,
    bg_color=(0.0, 0.0, 0.0, 1.0),
)
```

Sin el material, Open3D dibujaría el mismo objeto como puntos de color comunes. El material es lo que lo cambia al pipeline de splats.

Dentro de un notebook de Jupyter que se ejecuta en una máquina remota, importa en su lugar el `draw` del visualizador web. Recibe los mismos argumentos:

```python
from open3d.web_visualizer import draw
```

### Anti-aliasing para escenas de Mip-Splatting

MSAA está desactivado para las vistas de splats. En su lugar, Open3D ofrece una opción de **anti-aliasing gaussiano**, pensada para escenas que fueron **entrenadas con anti-aliasing**, como las producidas con Mip-Splatting. Actívala a través del material:

```python
mat = o3d.visualization.rendering.MaterialRecord()
mat.shader = "gaussianSplat"
mat.gaussian_splat_antialias = True
```

Esto aplica una compensación de densidad que cancela el aclarado causado por el filtro pasa bajos del shader. No la actives para escenas entrenadas sin anti-aliasing, porque se renderizarán demasiado oscuras.

## Transformar y recortar splats correctamente

Este es el detalle práctico más importante de esta versión. En la guía [Registro de nubes de puntos con Open3D](/posts/point-cloud-registration-open3d/) usamos `transform(T)` con una matriz de 4×4 en todas partes. **No hagas eso con splats anisotrópicos.** Una matriz afín general no puede actualizar de forma consistente las covarianzas gaussianas ni los coeficientes SH, así que la escena termina con formas distorsionadas o un color dependiente de la vista incorrecto.

Usa en su lugar los métodos que tienen en cuenta los splats:

- `scale(s, center)` multiplica las escalas lineales por `|s|`. Solo se admite el escalado **isotrópico** (uniforme).
- `rotate(R, center)` actualiza los cuaterniones y también rota los coeficientes SH de orden superior, para que los reflejos sigan apuntando en la dirección correcta.
- `translate(t)` mueve las posiciones.

Una pequeña función auxiliar que aplica una transformación de similitud en el orden **Escalar → Rotar → Trasladar** funciona tanto para splats como para mallas y nubes de puntos, porque todos exponen estos tres métodos:

```python
import numpy as np
import open3d as o3d


def apply_srt(geometry, scale=1.0, rot_deg=(0.0, 0.0, 0.0), t=(0.0, 0.0, 0.0)):
    """Escalar -> Rotar -> Trasladar en el lugar. Los ángulos de Euler son XYZ, en grados."""
    R = o3d.geometry.get_rotation_matrix_from_xyz(
        np.deg2rad(np.asarray(rot_deg, dtype=np.float64))
    )
    center = np.zeros(3, dtype=np.float64)
    geometry.scale(float(scale), center)
    geometry.rotate(np.asarray(R), center)
    geometry.translate(np.asarray(t, dtype=np.float64))
    return geometry


pcd = o3d.t.io.read_point_cloud("scene.ply")
# Muchas escenas 3DGS salen de COLMAP al revés: gíralas 180° alrededor de X
apply_srt(pcd, scale=1.0, rot_deg=(180.0, 0.0, 0.0))
```

Si obtuviste una matriz de 4×4 a partir de un registro, descompónla en rotación y traslación y pásalas a `rotate` y `translate`. Mientras la matriz sea rígida (sin cizallamiento ni escala no uniforme), eso equivale a la transformación completa.

### Recortar una región de interés

Las escenas entrenadas suelen incluir floaters y fondo lejano que no te interesan. Una nube de puntos tensorial se puede recortar con una caja delimitadora alineada a los ejes. Los splats fuera de la caja se eliminan, y los splats que se conservan mantienen todos sus atributos sin cambios:

```python
import open3d.core as o3c

aabb = o3d.t.geometry.AxisAlignedBoundingBox(
    o3c.Tensor([-1.5, -1.0, -1.5], o3c.float32),
    o3c.Tensor([1.5, 1.0, 1.5], o3c.float32),
)
cropped = pcd.crop(aabb)
print(f"{len(pcd.point.positions)} -> {len(cropped.point.positions)} splats")
```

Guarda el resultado con el escritor tensorial:

```python
o3d.t.io.write_point_cloud("scene_cropped.ply", cropped)
```

Volver a escribir en Gaussian PLY es la opción más segura, porque todas las herramientas de 3DGS pueden leerlo.

## Combinar splats con mallas y nubes de puntos

La principal fortaleza del soporte de splats de Open3D es que los splats viven en la **misma escena** que todo lo demás. A continuación hay un pequeño cargador genérico, basado en las banderas de tipo de geometría, que devuelve entradas listas para `draw`:

```python
import sys
from pathlib import Path

import open3d as o3d


def load_entry(path, name=None, **srt):
    path = Path(path)
    name = name or path.stem
    gtype = o3d.io.read_file_geometry_type(str(path))

    if gtype & o3d.io.CONTAINS_GAUSSIAN_SPLATS:
        geom = o3d.t.io.read_point_cloud(str(path))
        apply_srt(geom, **srt)
        mat = o3d.visualization.rendering.MaterialRecord()
        mat.shader = "gaussianSplat"
        return {"name": name, "geometry": geom, "material": mat}

    if gtype & o3d.io.CONTAINS_TRIANGLES:
        # Modelos glTF/OBJ con materiales y texturas
        model = o3d.io.read_triangle_model(str(path))
        for mesh_info in model.meshes:
            apply_srt(mesh_info.mesh, **srt)
        return {"name": name, "geometry": model}

    if gtype & o3d.io.CONTAINS_POINTS:
        geom = o3d.io.read_point_cloud(str(path))
        apply_srt(geom, **srt)
        return {"name": name, "geometry": geom}

    print(f"Unsupported file: {path}", file=sys.stderr)
    return None
```

Ahora podemos mezclar una escena de splats, un modelo glTF con texturas, una nube de puntos estilo LiDAR y algo de geometría procedural:

```python
import numpy as np

entries = [
    load_entry("scene.ply", name="garden", rot_deg=(180.0, 0.0, 0.0)),
    load_entry("vase.glb", name="vase", scale=0.5, t=(0.0, 0.2, 1.0)),
    load_entry("scan.ply", name="scan", t=(2.0, 0.0, 0.0)),
]
entries = [e for e in entries if e is not None]

# Una caja procedural con un material iluminado
box = o3d.geometry.TriangleMesh.create_box(0.3, 0.3, 0.3)
box.compute_vertex_normals()
box.paint_uniform_color([0.9, 0.3, 0.2])
box.translate([-0.5, 0.0, 0.5])
box_mat = o3d.visualization.rendering.MaterialRecord()
box_mat.shader = "defaultLit"
entries.append({"name": "box", "geometry": box, "material": box_mat})

# Un sistema de coordenadas te ayuda a verificar la orientación
frame = o3d.geometry.TriangleMesh.create_coordinate_frame(size=0.5)
entries.append({"name": "frame", "geometry": frame})

o3d.visualization.draw(
    entries,
    title="Splats + meshes + point clouds",
    show_ui=True,
    show_skybox=False,
    bg_color=(0.0, 0.0, 0.0, 1.0),
    ibl_intensity=100000,
)
```

La caja y el modelo glTF los rasteriza Filament. Los splats los compone el pipeline de cómputo y se ocluyen splat por splat frente a la profundidad de la malla, así que la caja oculta correctamente los splats que están detrás de ella. Esto es útil para colocar modelos CAD o BIM dentro de un entorno capturado, mostrar un escaneo LiDAR junto a una reconstrucción con splats del mismo sitio o agregar guías de medición.

## Renderizado offscreen: color y profundidad

Para trabajos por lotes, datasets y CI, normalmente quieres imágenes en lugar de una ventana. `OffscreenRenderer` renderiza las mismas escenas mixtas en imágenes en CPU:

```python
import matplotlib.pyplot as plt
import numpy as np
import open3d as o3d

WIDTH, HEIGHT = 1280, 720
renderer = o3d.visualization.rendering.OffscreenRenderer(WIDTH, HEIGHT)
renderer.scene.set_background([0.0, 0.0, 0.0, 1.0])

for entry in entries:
    geom = entry["geometry"]
    if isinstance(geom, o3d.visualization.rendering.TriangleMeshModel):
        renderer.scene.add_model(entry["name"], geom)
    else:
        mat = entry.get("material", o3d.visualization.rendering.MaterialRecord())
        renderer.scene.add_geometry(entry["name"], geom, mat)

# Encuadrar la escena: setup_camera(fov_deg, center, eye, up)
bounds = renderer.scene.bounding_box
center = bounds.get_center()
extent = np.linalg.norm(bounds.get_max_bound() - bounds.get_min_bound())
eye = center + np.array([0.0, -extent * 0.2, extent * 0.6])
renderer.setup_camera(60.0, center.tolist(), eye.tolist(), [0.0, -1.0, 0.0])

color = np.asarray(renderer.render_to_image())
depth = np.asarray(renderer.render_to_depth_image(z_in_view_space=True))

valid = depth[np.isfinite(depth) & (depth > 0)]
d_min, d_max = (valid.min(), valid.max()) if valid.size else (0.0, 1.0)

fig, axes = plt.subplots(1, 2, figsize=(16, 5))
axes[0].imshow(color)
axes[0].set_title("Color")
axes[0].axis("off")
im = axes[1].imshow(depth, cmap="plasma", vmin=d_min, vmax=d_max)
fig.colorbar(im, ax=axes[1], label="depth")
axes[1].set_title("Eye-space depth")
axes[1].axis("off")
plt.tight_layout()
plt.show()
```

Con `z_in_view_space=True`, la imagen de profundidad contiene **profundidad lineal en el espacio de la cámara** en unidades de la escena, que son metros si tu escena es métrica. Los píxeles donde no se renderizó nada no son finitos ni positivos, por eso el ejemplo los enmascara antes de calcular el rango de colores.

### Renderizar una secuencia giratoria

El mismo renderizador puede producir una órbita alrededor de la escena, lista para codificarse en un video con `ffmpeg`:

```python
from pathlib import Path

out_dir = Path("turntable")
out_dir.mkdir(exist_ok=True)

radius = extent * 0.6
n_frames = 120
for i in range(n_frames):
    angle = 2.0 * np.pi * i / n_frames
    eye = center + np.array(
        [radius * np.sin(angle), -extent * 0.2, radius * np.cos(angle)]
    )
    renderer.setup_camera(60.0, center.tolist(), eye.tolist(), [0.0, -1.0, 0.0])
    img = renderer.render_to_image()
    o3d.io.write_image(str(out_dir / f"frame_{i:04d}.png"), img)
```

```bash
ffmpeg -framerate 30 -i turntable/frame_%04d.png -pix_fmt yuv420p turntable.mp4
```

Como obtienes color y profundidad desde la misma cámara, este bucle también es una forma sencilla de crear datasets RGB-D sintéticos a partir de una reconstrucción con splats, por ejemplo para probar algoritmos basados en profundidad o el pipeline de integración TSDF de Open3D.

## Limitaciones conocidas y consejos

Las notas de la versión son explícitas sobre los puntos débiles actuales:

- **Sin OpenGL**: los splats necesitan Vulkan (Linux/Windows) o Metal (macOS). Si no aparece nada, revisa primero tu driver de Vulkan.
- **Problemas de hardware**: algunas plataformas pueden congelarse o fallar al mostrar splats. Las computadoras con Windows y una Intel Arc A770m son un caso conocido.
- **Límites de tiles**: los splats muy grandes, o muy cercanos a la cámara, pueden superar los límites de tiles y ser descartados. Las escenas muy densas pueden perder entradas de tiles cuando alcanzan su capacidad. Los parámetros de capacidad del material permiten ajustar estos límites. En la práctica, recortar los floaters y mantener la cámara a una distancia razonable de la escena ayuda mucho.
- **Sin MSAA**: usa `gaussian_splat_antialias` para escenas con anti-aliasing.
- **Transformaciones**: nunca apliques un `transform()` general de 4×4 a splats anisotrópicos. Limítate a `scale`, `rotate` y `translate`.

Algunos consejos prácticos:

- Recorta antes de renderizar. Eliminar los splats del fondo reduce el trabajo de ordenamiento y composición y ayuda a evitar los límites de tiles.
- Conserva un PLY maestro y usa SPZ para la distribución, ya que SPZ tiene pérdidas.
- Al combinar una escena de splats con datos métricos como LiDAR, recuerda que las escenas 3DGS entrenadas a partir de poses de COLMAP tienen una escala arbitraria. Primero estima una transformación de similitud, por ejemplo a partir de algunos puntos de control, y luego aplícala con `apply_srt`.

## Conclusión

Open3D 0.20 convierte los Gaussian splats de un formato aparte, solo para visores, en geometría común que puedes manipular con scripts. Puedes detectarlos con `read_file_geometry_type`, cargar archivos PLY, SPLAT o SPZ en un `PointCloud` tensorial, transformarlos y recortarlos con métodos que tienen en cuenta los splats, y renderizarlos junto a mallas y nubes de puntos con el shader `gaussianSplat`, ya sea de forma interactiva u offscreen con salida de color y profundidad. Para quienes ya usan Open3D para registro, reconstrucción o procesamiento LiDAR, esto significa que las reconstrucciones con splats pueden integrarse en los mismos pipelines de Python que el resto de los datos 3D, sin visores adicionales ni rasterizadores personalizados.

## Referencias

- [Notas de la versión de Open3D v0.20.0](https://github.com/isl-org/Open3D/releases/tag/v0.20.0)
- [Anuncio de Open3D 0.20: Gaussian splatting y soporte completo para GPU Intel](https://www.open3d.org/2026/09/24/open3d-v0-20-is-here-with-gaussian-splatting-and-full-intel-gpu-support/)
- [3D Gaussian Splatting en Open3D (tutorial oficial)](https://www.open3d.org/docs/latest/tutorial/visualization/gaussian_splatting.html)
- [Open3D v0.20 agrega renderizado de Gaussian splats y soporte para SPZ (Radiance Fields)](https://radiancefields.com/open3d-v0.20-adds-gaussian-splat-rendering-and-spz-support)
- [Formato SPZ de Niantic y ejemplos](https://github.com/nianticlabs/spz)
