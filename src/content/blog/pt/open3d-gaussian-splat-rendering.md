---
author: Obed Macallums
pubDatetime: 2026-11-20T02:21:53Z
title: "Renderizando Gaussian Splats 3D no Open3D 0.20"
featured: false
draft: false
tags:
  - open3d
  - gaussian-splatting
  - 3d
  - point-cloud
  - python
description: "Um guia prático do suporte a Gaussian splats adicionado no Open3D 0.20. Carregue arquivos Gaussian PLY, SPLAT e SPZ como nuvens de pontos tensoriais, inspecione seus atributos, transforme-os e recorte-os com segurança, renderize-os de forma interativa e offscreen, e combine-os com malhas e nuvens de pontos a partir do Python."
translationOf: "open3d-gaussian-splat-rendering"
sourceHash: "6734f0485a2563bc3dc249946ba1db5f1dfc0e4c9956d722c6b6736a39516164"
translatedAt: "2026-12-15T10:26:10.688Z"
---

Até pouco tempo atrás, visualizar uma cena de **3D Gaussian Splatting** a partir do Python significava usar um visualizador separado, um player web ou um rasterizador CUDA próprio. O **Open3D 0.20** mudou isso. Seu renderizador agora consegue desenhar Gaussian splats em janelas interativas e offscreen, na mesma cena que malhas PBR comuns e nuvens de pontos, e com oclusão de profundidade correta entre eles. Este tutorial cobre esse fluxo de trabalho do início ao fim: carregar arquivos `.ply`, `.splat` e `.spz`, inspecionar o que há dentro deles, transformá-los e recortá-los sem estragar sua aparência, e renderizar imagens de cor e profundidade para os seus próprios pipelines.

## Índice

## O que há de novo no Open3D 0.20

Se você leu [Gaussian Splatting vs. Fotogrametria Tradicional](/posts/gaussian-splatting-vs-traditional-photogrammetry/), sabe que uma cena 3DGS treinada é apenas um grande conjunto de gaussianas anisotrópicas. Cada uma tem uma posição, uma covariância (escala e rotação), uma opacidade e coeficientes de cor em harmônicos esféricos (SH). O Open3D 0.20 trata esse conjunto como uma geometria de primeira classe:

- **Formatos**: Gaussian splats são lidos em uma `PointCloud` tensorial a partir de três formatos: o **Gaussian PLY** produzido pela maioria dos códigos de treinamento, o formato binário **SPLAT**, popular na web, e o formato comprimido **SPZ** da Niantic. Os três terminam com o mesmo layout em memória.
- **Renderizador**: um pipeline de compute na GPU projeta, ordena e compõe os splats na imagem de cor. As malhas de triângulos continuam sendo desenhadas pelo Filament, e os splats sofrem oclusão de profundidade, splat por splat, em relação a elas.
- **Saída**: há suporte a anti-aliasing, saída de profundidade e renderização offscreen por meio do `OffscreenRenderer`.
- **Operações de geometria**: `scale`, `rotate`, `translate` e `crop` levam os splats em conta, então mantêm as covariâncias e a cor dependente da vista consistentes.

Esta versão adiciona **apenas renderização**, não treinamento. Você continua treinando as cenas com sua ferramenta de costume (a implementação de referência do 3DGS, gsplat, Nerfstudio, Postshot e assim por diante) e traz o resultado para o Open3D.

## Requisitos e instalação

Instale o Open3D 0.20 ou mais recente a partir do PyPI:

```bash
python -m venv .venv
source .venv/bin/activate
pip install "open3d>=0.20" numpy matplotlib requests
```

Alguns detalhes de plataforma importam para os splats:

- Há wheels publicados para **Python 3.10 a 3.14**. Os builds para macOS x86_64 foram descontinuados nesta versão, então em um Mac você precisa de Apple Silicon.
- A renderização de splats usa **Vulkan no Linux e no Windows** e **Metal no macOS**. O renderizador OpenGL não consegue desenhar splats, então você precisa de um driver de GPU atualizado com suporte a Vulkan.
- Em uma máquina Linux ou Windows com várias GPUs, você pode escolher qual dispositivo Vulkan o Open3D usa com as variáveis padrão do loader do Vulkan, como `VK_LOADER_DRIVERS_SELECT` ou `VK_LOADER_DEVICE_SELECT`. Defina-as antes de iniciar o Python.

Verifique a versão instalada:

```python
import open3d as o3d

print(o3d.__version__)  # should print 0.20.0 or newer
```

## Obtendo dados de exemplo

Você pode usar qualquer cena que você mesmo tenha treinado. Para acompanhar com dados públicos, a Niantic publica amostras SPZ no seu [repositório spz](https://github.com/nianticlabs/spz), e o tutorial oficial do Open3D usa algumas delas. A função auxiliar abaixo baixa uma delas para uma pasta local:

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

O restante do tutorial também usa um arquivo Gaussian PLY chamado `scene.ply`. Ele é o `point_cloud.ply` que a maioria dos treinadores de 3DGS grava ao final da otimização.

## Detectando arquivos de splats

A extensão `.ply` é ambígua. Como explicado em [Entendendo o formato de nuvem de pontos .PLY](/posts/ply-format/), um arquivo PLY pode conter uma malha, uma nuvem de pontos simples ou, com as propriedades de vértice certas, Gaussian splats. O Open3D 0.20 consegue inspecionar um arquivo antes de carregá-lo e informar quais tipos de geometria ele contém:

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

Essas flags são a base de um carregador genérico. Arquivos de splats passam pelo leitor de nuvens de pontos tensoriais, malhas por `read_triangle_model`, e todo o resto é tratado como uma nuvem de pontos simples. Vamos construir esse carregador mais adiante.

## Carregando e inspecionando Gaussian splats

Gaussian splats são carregados com o módulo de IO **tensorial**, `o3d.t.io`, e não com o legado `o3d.io.read_point_cloud`:

```python
pcd = o3d.t.io.read_point_cloud("splat_data/hornedlizard.spz")
print(pcd)
print("Number of splats:", len(pcd.point.positions))
```

Os parâmetros dos splats são armazenados como atributos de ponto nomeados. O tutorial oficial lista `positions`, `rot`, `scale`, `opacity`, `f_dc` e `f_rest`:

| Atributo    | Significado                                                                  |
| ----------- | ---------------------------------------------------------------------------- |
| `positions` | Centro (média) de cada gaussiana                                             |
| `rot`       | Orientação de cada gaussiana como um quatérnio                               |
| `scale`     | Extensão da gaussiana ao longo de seus três eixos locais                     |
| `opacity`   | Opacidade de cada splat                                                      |
| `f_dc`      | Coeficientes de harmônicos esféricos de grau 0 (a cor base)                  |
| `f_rest`    | Coeficientes SH de ordem superior que codificam a aparência dependente da vista |

Não fixe no código seus formatos ou intervalos. Imprima-os para o arquivo que você de fato carregou:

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

Vale a pena saber duas coisas sobre os formatos:

- **Arquivos SPLAT armazenam apenas a cor base.** Eles não têm coeficientes SH de ordem superior, então não suportam efeitos dependentes da vista, como reflexos especulares. Uma cena exportada para `.splat` parece "mais chapada" do que a mesma cena em PLY ou SPZ.
- **SPZ é comprimido, mas não sem perdas.** Ele quantiza os atributos para reduzir os arquivos em aproximadamente uma ordem de grandeza em comparação com PLY. Isso é ótimo para distribuição, mas mantenha o PLY original como sua cópia mestre.

Como uma cena de splats é apenas uma nuvem de pontos tensorial, você pode usar o NumPy para análises rápidas, como calcular os limites da cena:

```python
import numpy as np

xyz = pcd.point.positions.numpy()
print("Min bound:", xyz.min(axis=0))
print("Max bound:", xyz.max(axis=0))
print("Center:   ", xyz.mean(axis=0))
```

## Renderizando splats de forma interativa

Para renderizar uma nuvem de pontos tensorial como splats, atribua a ela um `MaterialRecord` com o shader `gaussianSplat` e passe-a para `o3d.visualization.draw` na forma de dicionário:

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

Sem o material, o Open3D desenharia o mesmo objeto como pontos coloridos comuns. É o material que o direciona para o pipeline de splats.

Dentro de um notebook Jupyter rodando em uma máquina remota, importe o `draw` do visualizador web. Ele recebe os mesmos argumentos:

```python
from open3d.web_visualizer import draw
```

### Anti-aliasing para cenas de Mip-Splatting

O MSAA fica desativado nas vistas de splats. Em vez disso, o Open3D oferece uma opção de **anti-aliasing gaussiano**, pensada para cenas que foram **treinadas com anti-aliasing**, como as produzidas com Mip-Splatting. Ative-a pelo material:

```python
mat = o3d.visualization.rendering.MaterialRecord()
mat.shader = "gaussianSplat"
mat.gaussian_splat_antialias = True
```

Isso aplica uma compensação de densidade que cancela o clareamento causado pelo filtro passa-baixa do shader. Não a ative para cenas treinadas sem anti-aliasing, porque elas serão renderizadas escuras demais.

## Transformando e recortando splats corretamente

Este é o detalhe prático mais importante da versão. No guia [Registro de nuvens de pontos com Open3D](/posts/point-cloud-registration-open3d/), usamos `transform(T)` com uma matriz 4×4 em todo lugar. **Não faça isso com splats anisotrópicos.** Uma matriz afim genérica não consegue atualizar de forma consistente as covariâncias das gaussianas e os coeficientes SH, então a cena acaba com formas distorcidas ou cor dependente da vista errada.

Use os métodos que levam os splats em conta:

- `scale(s, center)` multiplica as escalas lineares por `|s|`. Só há suporte para escala **isotrópica** (uniforme).
- `rotate(R, center)` atualiza os quatérnios e também rotaciona os coeficientes SH de ordem superior, para que os reflexos continuem apontando na direção certa.
- `translate(t)` move as posições.

Uma pequena função auxiliar que aplica uma transformação de similaridade na ordem **Escala → Rotação → Translação** funciona igualmente para splats, malhas e nuvens de pontos, porque todos eles expõem esses três métodos:

```python
import numpy as np
import open3d as o3d


def apply_srt(geometry, scale=1.0, rot_deg=(0.0, 0.0, 0.0), t=(0.0, 0.0, 0.0)):
    """Scale -> Rotate -> Translate in place. Euler angles are XYZ, in degrees."""
    R = o3d.geometry.get_rotation_matrix_from_xyz(
        np.deg2rad(np.asarray(rot_deg, dtype=np.float64))
    )
    center = np.zeros(3, dtype=np.float64)
    geometry.scale(float(scale), center)
    geometry.rotate(np.asarray(R), center)
    geometry.translate(np.asarray(t, dtype=np.float64))
    return geometry


pcd = o3d.t.io.read_point_cloud("scene.ply")
# Many 3DGS scenes come out of COLMAP upside down: flip them 180° around X
apply_srt(pcd, scale=1.0, rot_deg=(180.0, 0.0, 0.0))
```

Se você obteve uma matriz 4×4 a partir de um registro, decomponha-a em rotação e translação e passe-as para `rotate` e `translate`. Desde que a matriz seja rígida (sem cisalhamento, sem escala não uniforme), isso equivale à transformação completa.

### Recortando uma região de interesse

Cenas treinadas costumam incluir floaters e fundo distante que não interessam. Uma nuvem de pontos tensorial pode ser recortada com uma caixa delimitadora alinhada aos eixos. Os splats fora da caixa são removidos, e os splats mantidos conservam todos os seus atributos sem alterações:

```python
import open3d.core as o3c

aabb = o3d.t.geometry.AxisAlignedBoundingBox(
    o3c.Tensor([-1.5, -1.0, -1.5], o3c.float32),
    o3c.Tensor([1.5, 1.0, 1.5], o3c.float32),
)
cropped = pcd.crop(aabb)
print(f"{len(pcd.point.positions)} -> {len(cropped.point.positions)} splats")
```

Salve o resultado com o escritor tensorial:

```python
o3d.t.io.write_point_cloud("scene_cropped.ply", cropped)
```

Gravar de volta em Gaussian PLY é a escolha mais segura, porque qualquer ferramenta de 3DGS consegue lê-lo.

## Combinando splats com malhas e nuvens de pontos

O principal ponto forte do suporte a splats do Open3D é que os splats vivem na **mesma cena** que todo o resto. Abaixo está um pequeno carregador genérico, construído sobre as flags de tipo de geometria, que retorna entradas prontas para o `draw`:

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
        # glTF/OBJ models with materials and textures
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

Agora podemos misturar uma cena de splats, um modelo glTF texturizado, uma nuvem de pontos no estilo LiDAR e um pouco de geometria procedural:

```python
import numpy as np

entries = [
    load_entry("scene.ply", name="garden", rot_deg=(180.0, 0.0, 0.0)),
    load_entry("vase.glb", name="vase", scale=0.5, t=(0.0, 0.2, 1.0)),
    load_entry("scan.ply", name="scan", t=(2.0, 0.0, 0.0)),
]
entries = [e for e in entries if e is not None]

# A procedural box with a lit material
box = o3d.geometry.TriangleMesh.create_box(0.3, 0.3, 0.3)
box.compute_vertex_normals()
box.paint_uniform_color([0.9, 0.3, 0.2])
box.translate([-0.5, 0.0, 0.5])
box_mat = o3d.visualization.rendering.MaterialRecord()
box_mat.shader = "defaultLit"
entries.append({"name": "box", "geometry": box, "material": box_mat})

# A coordinate frame helps you check orientation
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

A caixa e o modelo glTF são rasterizados pelo Filament. Os splats são compostos pelo pipeline de compute e ocluídos, splat por splat, em relação à profundidade das malhas, então a caixa esconde corretamente os splats atrás dela. Isso é útil para posicionar modelos CAD ou BIM dentro de um ambiente capturado, exibir um escaneamento LiDAR ao lado de uma reconstrução em splats do mesmo local ou adicionar guias de medição.

## Renderização offscreen: cor e profundidade

Para jobs em lote, datasets e CI, normalmente você quer imagens em vez de uma janela. O `OffscreenRenderer` renderiza as mesmas cenas mistas em imagens na CPU:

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

# Frame the scene: setup_camera(fov_deg, center, eye, up)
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

Com `z_in_view_space=True`, a imagem de profundidade contém a **profundidade linear no espaço da câmera** em unidades da cena, que são metros se a sua cena for métrica. Pixels onde nada foi renderizado não são finitos nem positivos, e é por isso que o exemplo os mascara antes de calcular o intervalo de cores.

### Renderizando uma sequência turntable

O mesmo renderizador pode produzir uma órbita ao redor da cena, pronta para ser codificada em vídeo com o `ffmpeg`:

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

Como você obtém cor e profundidade a partir da mesma câmera, esse loop também é uma forma simples de criar datasets RGB-D sintéticos a partir de uma reconstrução em splats, por exemplo para testar algoritmos baseados em profundidade ou o pipeline de integração TSDF do Open3D.

## Limitações conhecidas e dicas

As notas de versão são explícitas sobre as arestas ainda não aparadas:

- **Sem OpenGL**: os splats precisam de Vulkan (Linux/Windows) ou Metal (macOS). Se nada aparecer, verifique primeiro o seu driver Vulkan.
- **Problemas de hardware**: algumas plataformas podem travar ou falhar ao exibir splats. Máquinas Windows com uma Intel Arc A770m são um caso conhecido.
- **Limites de tiles**: splats muito grandes, ou muito próximos da câmera, podem exceder os limites de tiles e ser descartados. Cenas muito densas podem perder entradas de tiles quando atingem a capacidade. Parâmetros de capacidade do material permitem ajustar esses limites. Na prática, recortar os floaters e manter a câmera a uma distância razoável da cena já ajuda bastante.
- **Sem MSAA**: use `gaussian_splat_antialias` para cenas com anti-aliasing.
- **Transformações**: nunca aplique um `transform()` 4×4 genérico a splats anisotrópicos. Fique com `scale`, `rotate` e `translate`.

Algumas dicas práticas:

- Recorte antes de renderizar. Remover splats do fundo reduz o trabalho de ordenação e composição e ajuda a evitar os limites de tiles.
- Mantenha um PLY mestre e use SPZ para distribuição, já que o SPZ tem perdas.
- Ao combinar uma cena de splats com dados métricos, como LiDAR, lembre-se de que cenas 3DGS treinadas a partir de poses do COLMAP têm escala arbitrária. Estime primeiro uma transformação de similaridade, por exemplo a partir de alguns pontos de controle, e depois aplique-a com `apply_srt`.

## Conclusão

O Open3D 0.20 transforma os Gaussian splats de um formato separado, apenas para visualização, em geometria comum que você pode manipular por script. Você pode detectá-los com `read_file_geometry_type`, carregar arquivos PLY, SPLAT ou SPZ em uma `PointCloud` tensorial, transformá-los e recortá-los com métodos que levam os splats em conta, e renderizá-los ao lado de malhas e nuvens de pontos com o shader `gaussianSplat`, seja de forma interativa ou offscreen, com saída de cor e profundidade. Para quem já usa o Open3D para registro, reconstrução ou processamento de LiDAR, isso significa que reconstruções em splats podem entrar nos mesmos pipelines Python que o restante dos dados 3D, sem visualizadores extras nem rasterizadores próprios.

## Referências

- [Notas de versão do Open3D v0.20.0](https://github.com/isl-org/Open3D/releases/tag/v0.20.0)
- [Anúncio do Open3D 0.20: Gaussian splatting e suporte completo a GPUs Intel](https://www.open3d.org/2026/09/24/open3d-v0-20-is-here-with-gaussian-splatting-and-full-intel-gpu-support/)
- [3D Gaussian Splatting no Open3D (tutorial oficial)](https://www.open3d.org/docs/latest/tutorial/visualization/gaussian_splatting.html)
- [Open3D v0.20 adiciona renderização de Gaussian splats e suporte a SPZ (Radiance Fields)](https://radiancefields.com/open3d-v0.20-adds-gaussian-splat-rendering-and-spz-support)
- [Formato SPZ da Niantic e amostras](https://github.com/nianticlabs/spz)
