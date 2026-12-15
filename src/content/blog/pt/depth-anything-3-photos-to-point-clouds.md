---
author: Obed Macallums
pubDatetime: 2026-12-15T14:58:32Z
title: "Reconstrução 3D feed-forward com Depth Anything 3: de fotos a nuvens de pontos"
featured: false
draft: false
tags:
  - 3d
  - point-clouds
  - deep-learning
  - pytorch
  - photogrammetry
description: "Execute o Depth Anything 3 em um conjunto de fotos para obter mapas de profundidade, poses de câmera e uma nuvem de pontos fundida em uma única passagem direta. Exporte o resultado para PLY com o Open3D e depois alinhe-o a um escaneamento LiDAR para medir o erro e ver como ele se compara com a fotogrametria."
translationOf: "depth-anything-3-photos-to-point-clouds"
sourceHash: "80443e98447efe2b95ee7cf65a90750edba39896e6bf87f56e31d6c70aae736b"
translatedAt: "2026-12-15T16:24:27.908Z"
---

Durante décadas, transformar fotos em 3D significava executar **Structure from Motion (SfM)** e **Multi-View Stereo (MVS)**: detectar features, fazer o matching, triangular, aplicar bundle adjustment e depois densificar. Uma nova família de modelos **feed-forward** pula a maior parte disso. Você entrega um conjunto de imagens a um transformer, e uma única passagem direta retorna mapas de profundidade e poses de câmera para cada vista. O **Depth Anything 3 (DA3)**, da ByteDance Seed, é um dos modelos mais fortes dessa família. Neste tutorial, vamos executar o DA3 em um conjunto de fotos, fundir suas saídas em uma nuvem de pontos colorida, exportá-la para PLY e alinhá-la a um escaneamento LiDAR para ver o quão precisa ela realmente é.

## Índice

## O que é reconstrução feed-forward?

O pipeline clássico, que abordamos em [Gaussian Splatting vs. fotogrametria tradicional](/posts/gaussian-splatting-vs-traditional-photogrammetry/), é iterativo e pesado em otimização. Cada etapa depende da anterior: se o matching de features falha em uma parede branca ou em uma janela reflexiva, as câmeras dessas vistas nunca são registradas, e tudo o que vem depois sofre.

Os modelos feed-forward aprendem todo o mapeamento de pixels para geometria. Modelos como o VGGT e o DA3 recebem N imagens de uma vez e preveem, para cada vista:

- um **mapa de profundidade** (distância ao longo do eixo de visão da câmera para cada pixel),
- um **mapa de confiança** para essa profundidade,
- os **extrínsecos** (pose) e os **intrínsecos** (distância focal e ponto principal) da câmera.

Como os mapas de profundidade e as poses são previstos em conjunto, eles são consistentes entre si. Você pode retroprojetar cada pixel em um referencial de mundo compartilhado e obter uma nuvem de pontos densa diretamente, sem etapa de MVS. Uma cena que leva uma hora em um pipeline clássico pode ser processada em segundos em uma GPU.

A contrapartida é que você está confiando no palpite de uma rede neural em vez de uma solução geométrica. É por isso que a segunda metade deste post mede o resultado contra o LiDAR.

## Como o Depth Anything 3 funciona

O [artigo do DA3](https://arxiv.org/abs/2511.10647) faz duas afirmações de design:

- **Um transformer simples é suficiente.** O backbone é um vision transformer padrão no estilo DINOv2, sem nenhuma arquitetura 3D especial. Os tokens de todas as vistas fazem atenção entre si, para que o modelo possa raciocinar entre as imagens.
- **Um único alvo de profundidade e raio.** Em vez de treinar muitas heads separadas (point maps, poses, profundidade etc.), o DA3 prevê a profundidade mais um raio por pixel. As poses de câmera podem ser derivadas desses raios ou de uma camera head leve.

Os autores relatam que o DA3 supera o VGGT em benchmarks de pose de câmera e de geometria multivista e supera o Depth Anything 2 em profundidade monocular. Esses são os números dos autores; mais adiante faremos nossa própria pequena verificação.

### Escolhendo um modelo

O repositório disponibiliza vários checkpoints no Hugging Face. Os que importam para reconstrução multivista são:

| Modelo | Parâmetros | Escala da saída | Licença |
| --- | --- | --- | --- |
| `DA3NESTED-GIANT-LARGE-1.1` | 1,40B | Métrica (metros) | CC BY-NC 4.0 |
| `DA3-GIANT-1.1` | 1,15B | Relativa | CC BY-NC 4.0 |
| `DA3-LARGE-1.1` | 0,35B | Relativa | CC BY-NC 4.0 |
| `DA3-BASE` | 0,12B | Relativa | Apache 2.0 |
| `DA3-SMALL` | 0,08B | Relativa | Apache 2.0 |

O modelo **nested** executa duas redes: o modelo giant any-view prevê a profundidade e as poses, e um modelo monocular de profundidade métrica fornece a escala. As duas são alinhadas com um ajuste por mínimos quadrados, de modo que os mapas de profundidade e as translações das câmeras saem em **metros**. Os outros modelos any-view retornam a geometria a menos de um fator de escala desconhecido, como uma reconstrução SfM clássica sem pontos de controle.

Os checkpoints `-1.1` são versões retreinadas; o README os recomenda no lugar dos originais. Atenção às licenças: os modelos giant e large são **não comerciais**. Se você precisa de um modelo adequado para uso comercial, use `DA3-BASE` ou `DA3-SMALL` e corrija a escala por conta própria (por exemplo, com o alinhamento ao LiDAR mostrado abaixo).

## Instalação

O DA3 é instalado a partir do seu repositório no GitHub. O `pyproject.toml` dele declara `requires-python = ">=3.9, <=3.13"` (o pip rejeita a 3.13.1 em diante, então de 3.9 a 3.12 é a faixa segura) e fixa `numpy<2`, então crie um ambiente novo:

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

O pacote já depende de `open3d`, `trimesh` e `huggingface_hub`, então eles vêm junto. Você precisa de uma GPU CUDA: o modelo roda sob `torch.autocast` com bfloat16 ou float16, e os checkpoints giant são grandes. Os pesos do modelo são baixados do Hugging Face no primeiro uso.

## Executando o Depth Anything 3 em um conjunto de fotos

Reúna de 10 a 50 fotos sobrepostas de uma cena, como você faria para fotogrametria: caminhe ao redor do objeto ou ao longo de uma fachada e mantenha uma boa sobreposição entre fotos consecutivas. Coloque-as em uma pasta e carregue o modelo:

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

Vale a pena entender alguns parâmetros:

- `process_res=504` (o padrão): as imagens são redimensionadas para que o lado **maior** tenha cerca de 504 pixels, arredondado para um múltiplo de 14 (o tamanho do patch do ViT). Os mapas de profundidade saem nessa resolução, não na resolução completa da sua câmera. Aumentá-lo gera nuvens mais densas, ao custo de memória da GPU.
- `use_ray_pose=True`: deriva as poses de câmera da ray head em vez do camera decoder. O README descreve isso como um pouco mais lento, porém mais preciso; o padrão é `False`.
- `ref_view_strategy`: o DA3 escolhe uma vista como referencial de referência. `"saddle_balanced"` é o padrão; a documentação sugere `"middle"` para sequências de vídeo.

`inference` também aceita imagens PIL ou arrays NumPy no lugar de caminhos.

### Inspecionando a predição

A chamada retorna uma dataclass `Prediction` com arrays NumPy:

```python
print("images:     ", prediction.processed_images.shape)  # (N, H, W, 3) uint8
print("depth:      ", prediction.depth.shape)             # (N, H, W) float32
print("confidence: ", prediction.conf.shape)              # (N, H, W)
print("extrinsics: ", prediction.extrinsics.shape)        # (N, 3, 4) world-to-camera
print("intrinsics: ", prediction.intrinsics.shape)        # (N, 3, 3)
print("metric:     ", bool(prediction.is_metric))
print("scale:      ", prediction.scale_factor)
```

Dois detalhes importam para o próximo passo:

1. **Os extrínsecos são world-to-camera** (convenção OpenCV/COLMAP) e são armazenados como matrizes 3×4. Para levar pontos do espaço da câmera para o espaço do mundo, você precisa da inversa.
2. **Os intrínsecos correspondem à resolução processada**, então eles se alinham com os mapas de profundidade pixel a pixel. Use `processed_images` para as cores, não os seus arquivos originais.

`processed_images` é a entrada redimensionada com a normalização ImageNet desfeita, como RGB `uint8`.

## Fundindo mapas de profundidade em uma nuvem de pontos

A retroprojeção usa a mesma matemática que você usaria para qualquer câmera de profundidade. Para um pixel `(u, v)` com profundidade `d`, o ponto no espaço da câmera é `d * K⁻¹ [u, v, 1]ᵀ`, e o ponto no espaço do mundo é esse ponto transformado pela matriz camera-to-world.

Também filtramos por confiança. A depth head do DA3 gera a confiança com uma ativação `exp(x) + 1`, então os valores estão sempre acima de 1.0. No modelo nested, os pixels de céu recebem uma profundidade distante com confiança exatamente 1.0, o menor valor possível, então um limiar estrito `>` também remove o céu.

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

`conf_percentile=40.0` corresponde ao padrão usado pelo exportador GLB do DA3 (`conf_thresh_percentile`). `max_depth` é uma rede de segurança para o fundo: com o modelo nested ele está em metros, então 80 m descartam tudo o que estiver muito atrás de um prédio. Com um modelo de escala relativa, deixe-o como `None` ou escolha um valor depois de olhar `prediction.depth`.

Nenhum dos arrays de entrada é modificado: `reshape` retorna views, e a indexação booleana cria cópias, então você pode chamar `fuse_depth_maps` novamente com limiares diferentes sobre o mesmo `prediction`.

## Exportando para PLY com o Open3D

Todas as vistas contribuem com pontos para as mesmas superfícies, então a nuvem fundida é redundante e levemente ruidosa onde as vistas discordam. Um downsample por voxel e um filtro estatístico de outliers a limpam antes de salvá-la como um [arquivo PLY](/posts/ply-format/):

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

`voxel_down_sample` calcula a média dos pontos e das cores dentro de cada voxel, e `remove_statistical_outlier` descarta os pontos cuja distância média aos seus 20 vizinhos mais próximos fica mais de dois desvios-padrão acima da média. Abra o PLY no CloudCompare, no MeshLab ou com `o3d.visualization.draw_geometries([pcd])`.

O referencial do mundo é definido pelo modelo (ancorado em sua vista de referência), não por um sistema de coordenadas geográficas. O Y aponta para baixo e o Z para a frente, como no OpenCV, então a cena pode aparecer de cabeça para baixo em visualizadores que assumem Y para cima.

### O atalho pela CLI

Se você só precisa de uma olhada rápida, o comando `da3` faz a inferência e a exportação em um só passo. `auto` detecta que a entrada é uma pasta de imagens:

```bash
da3 auto data/facade_photos \
    --model-dir depth-anything/DA3NESTED-GIANT-LARGE-1.1 \
    --export-format mini_npz-glb \
    --export-dir workspace/facade \
    --use-ray-pose \
    --auto-cleanup
```

Isso grava `scene.glb` (uma nuvem de pontos colorida com wireframes das câmeras, rotacionada para a convenção Y para cima do glTF e centralizada na cena) e `exports/mini_npz/results.npz` com os arrays `depth`, `conf`, `extrinsics` e `intrinsics`. Use a API Python quando quiser controle sobre a filtragem, como acima.

### Quando você já tem as poses das câmeras

Se você tem poses do COLMAP, de um drone RTK ou de um sistema de mapeamento móvel, o DA3 pode usá-las como entrada (profundidade condicionada à pose), o que, segundo os autores, melhora a consistência da profundidade. `inference` aceita `extrinsics` (N×4×4, world-to-camera) e `intrinsics` (N×3×3, para o tamanho original da imagem; o DA3 os reescala junto com as imagens). Com o padrão `align_to_input_ext_scale=True`, a profundidade de saída é reescalada para as unidades das suas poses. Para um projeto COLMAP com as pastas `images/` e `sparse/`, a CLI cuida disso diretamente:

```bash
da3 auto data/colmap_project \
    --model-dir depth-anything/DA3-LARGE-1.1 \
    --sparse-subdir 0 \
    --export-dir workspace/colmap_project \
    --auto-cleanup
```

Esse é um híbrido útil: deixe um pipeline clássico (ou o GNSS) fornecer as poses e o georreferenciamento delas, e deixe o DA3 fornecer a profundidade densa, inclusive nas superfícies sem textura onde o MVS deixa buracos.

## Comparando com LiDAR

Uma nuvem de pontos que parece boa não é necessariamente precisa. Se você tem um escaneamento LiDAR da mesma cena (de um scanner terrestre, de um dispositivo SLAM portátil ou de um levantamento aéreo), pode medir o erro. Primeiro recorte o LiDAR para a área fotografada, por exemplo com o [PDAL](/posts/pdal-point-clouds/), e depois carregue-o com o laspy:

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

O [post sobre .LAS e .LAZ](/posts/las-laz-format/) explica o formato e os campos de escala/offset que `las.xyz` aplica por você.

### Alinhando as duas nuvens

A nuvem do DA3 vive no referencial próprio do modelo, então precisamos de uma transformação rígida para levá-la até o LiDAR. Usamos a abordagem global-depois-local do [guia de registro](/posts/point-cloud-registration-open3d/): features FPFH com RANSAC para um alinhamento grosseiro e depois ICP para refiná-lo.

A novidade está no ICP final: deixamos que ele estime também uma **escala** (`with_scaling=True`). A escala encontrada indica o quanto a escala métrica do DA3 está errada. Um valor de 1.03 significa que o DA3 deixou a cena 3% pequena demais.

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

A etapa de RANSAC assume que as duas nuvens têm aproximadamente a mesma escala, e é por isso que o modelo nested métrico importa aqui. Com um modelo de escala relativa, o RANSAC sobre features FPFH geralmente falha. Nesse caso, escolha manualmente três ou mais pontos correspondentes (cantos de prédios funcionam bem) para obter a transformação inicial e depois execute o mesmo ICP com escala.

O registro global entre sensores diferentes também é mais difícil do que entre dois escaneamentos LiDAR: as densidades diferem e as fotos só veem as superfícies que a câmera viu. Se o fitness do RANSAC for baixo, tente um `VOXEL` maior ou recorte as duas nuvens de forma mais justa.

### Medindo a distância nuvem a nuvem

Com as nuvens alinhadas, calcule a distância de cada ponto do DA3 até o ponto LiDAR mais próximo e pinte a nuvem de acordo com o erro:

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

`compute_point_cloud_distance` é unilateral: mede o quão longe os pontos do DA3 estão do LiDAR, não quanto do LiDAR as fotos cobriram. Lacunas na cobertura fotográfica não aparecem como erro, então também compare as nuvens lado a lado.

O que esperar depende muito da cena. Em geral, observe:

- **Deriva de escala:** o fator de escala do ICP é uma medida direta de quão bem a head métrica adivinhou o tamanho da cena.
- **Planos curvados:** fachadas longas ou pisos que se curvam levemente são uma falha típica da profundidade aprendida; eles aparecem como um gradiente de cor na nuvem de erro.
- **Estruturas finas e bordas:** os mapas de profundidade são suaves nas bordas dos objetos, o que cria "flying pixels" entre o primeiro plano e o fundo. O filtro de confiança remove a maioria deles, mas não todos.

## DA3 vs. fotogrametria vs. LiDAR

Esta não é uma história de substituição. Cada fonte tem um lugar claro:

| Critério | Depth Anything 3 | Fotogrametria SfM + MVS | LiDAR |
| --- | --- | --- | --- |
| Tempo de processamento | Segundos em uma GPU | De minutos a horas | Rápido (no próprio sensor) |
| Entrada | Quaisquer fotos sobrepostas, mesmo poucas vistas | Muitas fotos com grande sobreposição | Scanner dedicado |
| Superfícies sem textura | Preenche (prior aprendido) | Buracos ou ruído | Medidas diretamente |
| Escala absoluta | Estimada (modelo nested) ou nenhuma | Requer GCPs, GNSS ou uma barra de escala | Nativa |
| Garantias geométricas | Nenhuma; é uma predição | Triangulação com incerteza conhecida | Medição direta de distância |
| Resolução da saída | Limitada por `process_res` | Resolução completa da imagem | Espaçamento de pontos do sensor |
| Georreferenciamento | Nenhum, a menos que você forneça poses | Com GCPs ou GNSS | Com GNSS/INS |

Use o DA3 quando precisar de uma reconstrução rápida e de aparência completa: pré-visualizações em campo, robótica, inicialização para [Gaussian Splatting](/posts/gsplat-lidar-gaussian-splats/) ou preenchimento de buracos em um resultado de MVS. Use fotogrametria ou LiDAR quando os números forem usados para engenharia, topografia ou medições com valor legal. A configuração mais interessante é uma combinação: o LiDAR ou o GNSS fornecem a escala e o georreferenciamento, e o DA3 acrescenta geometria densa e cor a partir de fotos baratas.

## Dicas práticas

- **A memória da GPU cresce com o número de vistas.** Todas as vistas fazem atenção entre si, então a memória e o tempo crescem rapidamente com N. Para vídeos longos, o repositório inclui o **DA3-Streaming**, que executa a inferência em janelas deslizantes.
- **A resolução é um ajuste, não um limite fixo.** Experimente `process_res=756` ou mais quando tiver memória; o detalhe da profundidade melhora e a nuvem fica mais densa.
- **A ordem importa para vídeo.** Para frames sequenciais, `ref_view_strategy="middle"` é o que a documentação recomenda.
- **Verifique as licenças** antes de usar os checkpoints giant ou large em um produto comercial.
- **Mantenha o filtro de confiança.** Sem ele, a nuvem fundida se enche de pontos de baixa confiança nas descontinuidades de profundidade.

## Conclusão

O Depth Anything 3 transforma uma pasta de fotos em mapas de profundidade, poses de câmera e uma nuvem de pontos métrica em uma única passagem direta, sem matching de features nem bundle adjustment. Neste tutorial, executamos o modelo nested pela API Python, retroprojetamos seus mapas de profundidade com filtragem por confiança, limpamos e exportamos o resultado para PLY com o Open3D e o alinhamos a um escaneamento LiDAR para medir tanto o erro de escala quanto a distância ponto a ponto. O padrão é geral: trate a reconstrução feed-forward como uma estimativa rápida e densa, mas não verificada, e use LiDAR, pontos de controle ou poses conhecidas sempre que a precisão importar.

## Referências

- [Depth Anything 3: Recovering the Visual Space from Any Views (arXiv 2511.10647)](https://arxiv.org/abs/2511.10647)
- [Repositório do Depth Anything 3 no GitHub](https://github.com/ByteDance-Seed/Depth-Anything-3)
- [Documentação da API Python do Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/API.md)
- [Documentação da CLI do Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3/blob/main/docs/CLI.md)
- [Página do projeto Depth Anything 3](https://depth-anything-3.github.io)
- [LiDAR-VGGT: Cross-Modal Coarse-to-Fine Fusion for Globally Consistent and Metric-Scale Dense Mapping (arXiv 2511.01186)](https://arxiv.org/abs/2511.01186)
- [Documentação do Open3D](https://www.open3d.org/docs/release/)
- [Documentação do laspy](https://laspy.readthedocs.io/)
