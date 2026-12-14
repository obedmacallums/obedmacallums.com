---
author: Obed Macallums
pubDatetime: 2026-12-04T18:55:40Z
title: "Modelos fundacionales para nubes de puntos: fine-tuning de Sonata y Utonia para segmentación"
featured: false
draft: false
tags:
  - point-cloud
  - deep-learning
  - pytorch
  - segmentation
  - lidar
description: "Aprende a cargar encoders Point Transformer V3 preentrenados de Sonata y Utonia, extraer features por punto de tiles LiDAR y hacerles fine-tuning para segmentación semántica en PyTorch, con linear probing, fine-tuning completo y una comparación justa contra un baseline de PointNet++."
translationOf: "point-cloud-foundation-models-sonata-utonia"
sourceHash: "b8f592a2dfb0755dbc78bab5cb6e79bd95aae4307a582e000e58aaa71f37c6a8"
translatedAt: "2026-12-14T23:10:44.131Z"
---

En el [post de PointNet++](/posts/semantic-segmentation-pointnet-plus-plus/) construimos una red de segmentación desde cero y la entrenamos de extremo a extremo. Sigue siendo la mejor manera de entender el aprendizaje basado en puntos, pero en 2026 ya no es el mejor _punto de partida_ para un proyecto real. Los **modelos fundacionales para nubes de puntos** autosupervisados, como **Sonata** (Meta, CVPR 2025) y **Utonia** (Pointcept, ICML 2026), incluyen encoders **Point Transformer V3 (PTv3)** preentrenados cuyas features ya tienen significado semántico. En lugar de aprender la geometría desde cero, agregas una cabeza pequeña y haces fine-tuning. En esta guía cargamos ambos encoders, convertimos su salida jerárquica en features por punto, ejecutamos un linear probe y un fine-tuning completo sobre un dataset LiDAR, y planteamos una comparación honesta contra un baseline de PointNet++.

## Tabla de contenidos

## Por qué usar modelos fundacionales para nubes de puntos

Etiquetar nubes de puntos es caro. Anotar punto por punto un solo kilómetro cuadrado de LiDAR aéreo puede tomar días, y datasets de interiores como ScanNet o S3DIS tardaron años en armarse. Los modelos entrenados desde cero, como PointNet++, necesitan muchos de esos datos etiquetados antes de generalizar.

Los modelos fundacionales cambian la ecuación económica. Se preentrenan con objetivos **autosupervisados** sobre grandes colecciones de escaneos sin etiquetar, así que aprenden estructura geométrica y semántica genérica (planos, bordes, partes de objetos, "esta región parece vegetación") sin ninguna etiqueta. Más adelante solo necesitas las etiquetas suficientes para mapear esas features a tus clases.

El paper de Sonata ilustra el efecto con **linear probing**: congelar el encoder y entrenar solo una capa lineal encima. En segmentación semántica sobre ScanNet, Sonata reporta que la precisión del linear probe sube de 21.8% a **72.5% mIoU** y, con solo el 1% de las etiquetas de entrenamiento de ScanNet, una mejora de 25.8% a 45.3% mIoU. Esas son cifras de los autores, no algo que reproduzcamos aquí, pero explican por qué el campo se está alejando de entrenar redes de puntos desde cero.

## Sonata y Utonia en pocas palabras

Ambos proyectos comparten los mismos componentes:

- **Backbone**: Point Transformer V3, un transformer que serializa los puntos a lo largo de curvas que llenan el espacio y aplica atención dentro de parches. En estas versiones es **solo encoder**; no hay decoder.
- **Entrada**: un dict de Python con arrays `coord`, `color` y `normal` de forma `(N, 3)`, más un array opcional de etiquetas `segment`.
- **Preprocesamiento**: transforms al estilo de Pointcept, sobre todo `GridSample`, que voxeliza la nube y devuelve un índice `inverse` para volver a mapear a los puntos originales.
- **Salida**: una estructura jerárquica `Point`. Cada nivel de pooling guarda un `pooling_parent` y un `pooling_inverse`, así que puedes recorrerla de vuelta hasta la resolución completa.

Las diferencias que importan en la práctica:

| Aspecto            | Sonata                                       | Utonia                                                 |
| ------------------ | -------------------------------------------- | ------------------------------------------------------ |
| Paper              | CVPR 2025                                    | ICML 2026                                              |
| Objetivo           | Features de puntos autosupervisadas fiables  | Un solo encoder para todos los dominios de nubes de puntos |
| Hugging Face       | `facebook/sonata`                            | `Pointcept/Utonia`                                     |
| Nombres de modelos | `sonata`                                     | `utonia`, `utonia_small`, `utonia_tiny`                |
| Paquete de Python  | `sonata`                                     | `utonia`                                               |
| Licencia de pesos  | CC-BY-NC 4.0                                 | CC-BY-NC 4.0                                           |

Utonia se basa en Sonata (y en Concerto) y está entrenado explícitamente para funcionar con escaneos de interiores, LiDAR de exteriores, objetos y datos de manipulación robótica, lo que lo convierte en la opción más natural para LiDAR aéreo o móvil. El código de ambos es Apache 2.0, pero los **pesos son no comerciales** debido a los datasets usados en el preentrenamiento. Revisa esto antes de construir un producto sobre ellos.

## Instalación

Ambos repositorios ofrecen un entorno conda independiente (CUDA 12.4, PyTorch 2.5.0) y un "package mode" para integrar el modelo en tu propio código. Para un proyecto de fine-tuning, el package mode es la opción correcta. Instala primero PyTorch y CUDA, y luego las dependencias sparse y de atención:

```bash
# Ajusta las versiones de cu124 / torch a tu entorno
pip install spconv-cu124
pip install torch-scatter -f https://data.pyg.org/whl/torch-2.5.0+cu124.html
pip install git+https://github.com/Dao-AILab/flash-attention.git  # opcional
pip install huggingface_hub timm

# Instala los encoders como paquetes
git clone https://github.com/facebookresearch/sonata.git
cd sonata && python setup.py install && cd ..

git clone https://github.com/pointcept/utonia.git
cd utonia && python setup.py install && cd ..

# Utilidades para este tutorial
pip install "laspy[lazrs]" open3d "numpy==1.26.4"
```

FlashAttention es opcional. Si no está disponible, ambas librerías aceptan un `custom_config` que lo desactiva, lo cual manejamos en el código de carga más abajo. NumPy se fija en 1.26.4 porque los repositorios indican que Open3D todavía no es compatible con NumPy 2.x en su configuración.

## Cargar los encoders preentrenados

Los pesos se descargan de Hugging Face en el primer uso y se guardan en caché en `~/.cache/sonata/ckpt` o `~/.cache/utonia/ckpt` (puedes cambiarlo con `download_root`). Escribamos un helper que cargue cualquiera de los dos encoders y que funcione sin problemas cuando falte FlashAttention:

```python
import importlib.util

import torch


def has_flash_attn() -> bool:
    return importlib.util.find_spec("flash_attn") is not None


def load_encoder(name: str = "utonia", device: str = "cuda"):
    """Carga un encoder PTv3 preentrenado de Sonata o Utonia."""
    flash = has_flash_attn()

    if name.startswith("utonia"):
        import utonia

        # Utonia lee la arquitectura del checkpoint; solo cambia flash
        custom_config = None if flash else dict(enable_flash=False)
        model = utonia.model.load(
            name, repo_id="Pointcept/Utonia", custom_config=custom_config
        )
    elif name == "sonata":
        import sonata

        # El README de Sonata también reduce el tamaño de parche cuando flash está desactivado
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

`utonia_small` y `utonia_tiny` son variantes más ligeras. Sus anchos de features difieren del modelo base y se leen automáticamente del checkpoint, por eso nuestra cabeza de segmentación más abajo infiere su tamaño de entrada en lugar de fijarlo en el código.

## Preparar los tiles LiDAR

Nuestro ejemplo es un dataset de LiDAR aéreo en formato LAS/LAZ con códigos de clasificación ASPRS. Si necesitas repasar el formato, consulta [Introducción a los formatos de nubes de puntos .LAS y .LAZ](/posts/las-laz-format/); para dividir levantamientos grandes en tiles, [Procesamiento de nubes de puntos con PDAL](/posts/pdal-point-clouds/) muestra cómo hacerlo con `filters.splitter`.

### Leer puntos y etiquetas

Los encoders esperan `coord`, `color` y `normal`. Los archivos LAS rara vez contienen normales, así que las estimamos con Open3D. También remapeamos los códigos ASPRS a un conjunto compacto de clases de entrenamiento y centramos cada tile para que las coordenadas sean pequeñas:

```python
import laspy
import numpy as np
import open3d as o3d

# Código ASPRS -> clase de entrenamiento (todo lo demás se ignora)
ASPRS_TO_CLASS = {2: 0, 3: 1, 4: 1, 5: 1, 6: 2, 9: 3}  # suelo, vegetación, edificio, agua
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
    coord -= coord.mean(axis=0)  # centrar el tile
    coord = coord.astype(np.float32)

    if {"red", "green", "blue"} <= set(las.point_format.dimension_names):
        # LAS guarda el color en 16 bits; los transforms esperan 0-255
        color = np.vstack([las.red, las.green, las.blue]).T / 256.0
    else:
        color = np.zeros_like(coord)  # los README recomiendan rellenar con ceros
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

Los canales faltantes deben **rellenarse con ceros** en lugar de eliminarse, porque la capa de entrada del encoder preentrenado espera un número fijo de canales de features.

### El pipeline de transforms

Utonia expone un práctico `utonia.transform.default(...)`. Su primer argumento, `scale`, controla la granularidad (valores más grandes dan resultados más finos); la demo oficial de exteriores usa `0.2` con `apply_z_positive=False`. Para Sonata, el pipeline por defecto es `sonata.transform.default()`; el pipeline explícito del README usa `GridSample` con `grid_size=0.02`, lo que refleja sus datos de entrenamiento a escala de interiores:

```python
import utonia
import sonata


def build_transform(name: str):
    if name.startswith("utonia"):
        # LiDAR de exteriores: sin desplazamiento z-positive, coordenadas sin normalizar
        return utonia.transform.default(
            0.2, apply_z_positive=False, normalize_coord=False
        )
    return sonata.transform.default()
```

El valor de `scale` es un hiperparámetro que vale la pena ajustar según tu sensor y densidad de puntos. Los pipelines por defecto incluyen `GridSample`, que devuelve el índice `inverse` del que dependemos para mapear las predicciones de vuelta a cada punto original.

## De la salida jerárquica a features por punto

Llamar al encoder devuelve el nivel **más grueso** de la jerarquía. Para obtener un vector de features por punto (tras el grid sampling), recorre de vuelta los enlaces `pooling_parent`, concatenando las features de cada nivel con las features hijas sobremuestreadas. Esto es exactamente lo que hacen las demos oficiales de segmentación (`demo/2_sem_seg.py` en ambos repositorios) antes de aplicar su cabeza lineal:

```python
def upcast_features(point):
    """Recorre hacia arriba la jerarquía de pooling, concatenando features en cada nivel."""
    while "pooling_parent" in point.keys():
        parent = point.pop("pooling_parent")
        inverse = point.pop("pooling_inverse")
        parent.feat = torch.cat([parent.feat, point.feat[inverse]], dim=-1)
        point = parent
    return point
```

El `point.feat` resultante tiene una fila por cada vóxel producido por `GridSample`. Indexar con `point.inverse` lo mapea de vuelta a los puntos **originales**, así que podemos calcular la pérdida contra las etiquetas originales.

Antes de entrenar cualquier cosa, vale la pena ejecutar las demos de visualización PCA de cualquiera de los dos repositorios sobre uno de tus tiles (por ejemplo `python demo/7_pca_outdoor.py` en Utonia). Si techos, árboles y suelo aparecen con colores distintos en la proyección PCA, las features ya separan tus clases y una cabeza pequeña funcionará bien.

## Construir el modelo de segmentación

Envolvemos el encoder y la cabeza en un solo `nn.Module`. La cabeza usa `nn.LazyLinear`, así que su ancho de entrada se infiere en el primer forward pass, sin importar qué variante del encoder carguemos:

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

Recuerda que `LazyLinear` debe ver un batch antes de que construyas el optimizador; de lo contrario, sus parámetros siguen sin inicializar. Hacemos ese calentamiento en el script de entrenamiento.

### Mover una muestra a la GPU

Los transforms devuelven un dict de tensores y metadatos. Siguiendo los README, movemos solo los tensores:

```python
def to_device(data_dict: dict, device: str = "cuda") -> dict:
    for key, value in data_dict.items():
        if isinstance(value, torch.Tensor):
            data_dict[key] = value.to(device, non_blocking=True)
    return data_dict


def prepare(sample: dict, transform, device: str = "cuda"):
    labels = torch.from_numpy(sample["segment"]).to(device)
    # Copia los arrays: algunos transforms los modifican in place (ver abajo)
    data = {k: v.copy() for k, v in sample.items() if k != "segment"}
    data = to_device(transform(data), device)
    return data, labels
```

Mantenemos las etiquetas originales fuera del transform y las comparamos contra `feat[point.inverse]`, así el código de entrenamiento no depende de qué claves conserva el paso `Collect` de cada librería.

El `.copy()` no es opcional. Varios transforms al estilo de Pointcept escriben sobre los arrays de entrada en lugar de devolver arrays nuevos: el `RandomScale` de Utonia hace `data_dict["coord"] *= scale`, y `CenterShift` resta in place. Como mantenemos los tiles en memoria y los transformamos de nuevo en cada paso, omitir la copia encogería las coordenadas guardadas por un factor de 0.2 cada vez que se usa un tile, hasta que todos los puntos colapsaran en el mismo vóxel. Las demos oficiales nunca se topan con esto porque transforman cada nube una sola vez.

## Estrategia 1: Linear probing

El linear probing congela el encoder y entrena solo la cabeza. Es rápido, necesita poca memoria y te dice qué tan buenas son las features preentrenadas para tus clases:

```python
def configure_linear_probe(model: FoundationSegmenter):
    model.encoder.eval()
    for p in model.encoder.parameters():
        p.requires_grad = False
    return torch.optim.AdamW(model.head.parameters(), lr=1e-3, weight_decay=0.01)
```

Como no fluyen gradientes por el encoder, incluso puedes precalcular las features y guardarlas en disco, y luego entrenar la cabeza en CPU en segundos. Eso hace del linear probing un excelente primer experimento y una forma barata de comparar Sonata, Utonia y las variantes más pequeñas de Utonia con tus datos.

## Estrategia 2: Fine-tuning completo

Cuando el probe se estanca, descongela el encoder. La regla clave es actualizar los pesos preentrenados **con mucha más suavidad** que la cabeza recién inicializada; de lo contrario, destruyes las representaciones por las que viniste. Los grupos de parámetros con distintas tasas de aprendizaje se encargan de esto:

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

Un punto intermedio común es congelar las primeras etapas y hacer fine-tuning solo de los últimos bloques del encoder, lo que reduce la memoria y el sobreajuste en datasets pequeños. Inspecciona `model.encoder.named_parameters()` para elegir qué bloques descongelar.

## Medir el mIoU

Antes de escribir el loop de entrenamiento, necesitamos una métrica de validación. Usamos el **IoU medio** sobre los puntos a resolución completa, acumulando una matriz de confusión a lo largo de todos los tiles de validación para que los tiles grandes pesen más que los pequeños:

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

`GridSample` en `mode="train"` elige un punto aleatorio por vóxel con NumPy, así que dos evaluaciones del mismo modelo pueden diferir ligeramente. Para las cifras finales, llama a `np.random.seed(0)` antes de `evaluate()` para que el muestreo de vóxeles, y por lo tanto la métrica, sea repetible entre ejecuciones.

## El loop de entrenamiento

Las nubes de puntos tienen un número distinto de puntos por tile, así que el enfoque robusto más sencillo es **un tile por paso** con acumulación de gradientes. (Ambas librerías permiten agrupar varias nubes en un batch concatenándolas y agregando una clave de índice `batch`, pero un tile por paso mantiene el código corto). Entrenamos con autocast en bfloat16, que FlashAttention requiere de todos modos, y usamos cross-entropy por punto que omite los puntos sin etiqueta:

```python
import math
import random
from pathlib import Path

DEVICE = "cuda"
ENCODER = "utonia"  # o "utonia_small", "utonia_tiny", "sonata"
STRATEGY = "linear"  # o "finetune"
NUM_EPOCHS = 30
ACCUM_STEPS = 4

# Un archivo LAS/LAZ por tile, ya divididos en carpetas train y val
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

# Materializa los pesos de LazyLinear antes de crear el optimizador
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

        # Da un paso cada ACCUM_STEPS tiles, y en el último tile de la época para que
        # los gradientes sobrantes nunca se filtren a la siguiente época
        if (step + 1) % ACCUM_STEPS == 0 or step + 1 == len(train_tiles):
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
            optimizer.step()
            scheduler.step()
            optimizer.zero_grad(set_to_none=True)

    val_miou = evaluate(model, val_tiles, transform)
    print(f"epoch {epoch:02d}  val mIoU {val_miou:.3f}")
```

Ten en cuenta que el transform se aplica en cada paso, por eso `prepare()` copia los arrays primero. Los pipelines por defecto agregan muy poca aleatoriedad: el `RandomScale` de Utonia recibe `scale=[s, s]`, así que siempre multiplica por el mismo factor (actúa como una conversión de unidades, no como un augmentation), y la única parte aleatoria es `GridSample` en `mode="train"`, que elige un punto distinto dentro de cada vóxel en cada llamada. Si tu dataset es pequeño, agrega augmentations reales, como rotación aleatoria alrededor del eje z, volteos aleatorios y jitter, a un pipeline `Compose` personalizado solo para entrenamiento. El gradient clipping y la precisión mixta se tratan con más detalle en [Técnicas avanzadas en PyTorch](/posts/advanced-techniques-in-pytorch/).

## Comparación con PointNet++

Para saber si un modelo fundacional vale su complejidad adicional, entrena el modelo `PointNet2Seg` del [post de PointNet++](/posts/semantic-segmentation-pointnet-plus-plus/) con **los mismos tiles, el mismo mapeo de clases y la misma partición de validación**, y reporta la misma métrica `evaluate`. Luego compara según los ejes que realmente determinan la decisión:

| Pregunta                          | Cómo medirlo                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Precisión con todas las etiquetas | mIoU de validación de PointNet++ vs. linear probe vs. fine-tuning completo                            |
| Eficiencia de etiquetas           | Repite con el 1%, 10% y 100% de los tiles de entrenamiento                                            |
| Comportamiento por clase          | IoU por clase, sobre todo en clases poco frecuentes como el agua                                      |
| Costo de entrenamiento            | Parámetros entrenables y horas de GPU hasta la convergencia                                           |
| Costo de inferencia               | Puntos por segundo y memoria máxima de GPU en un tile completo                                        |
| Licencias                         | ¿Puedes distribuir pesos CC-BY-NC? Si no, PointNet++ (o tu propio preentrenamiento) gana por defecto  |

La curva de eficiencia de etiquetas es donde los modelos fundacionales suelen destacar, y es exactamente lo que mide el experimento con el 1% de ScanNet del paper de Sonata. No asumas que ese resultado se traslada a tu sensor: el LiDAR aéreo con puntos dispersos y sin color es distinto de los escaneos densos RGB-D de interiores, por eso importa medir con tus propios datos.

## Consejos prácticos

- **Empieza con Utonia para LiDAR de exteriores.** Está entrenado en varios dominios, y las variantes `utonia_tiny` y `utonia_small` son útiles para iterar rápido antes de escalar.
- **Ajusta la escala de la grilla.** El argumento `scale` (Utonia) o `grid_size` (Sonata) determina cuántos vóxeles ve el encoder; demasiado grueso pierde estructuras delgadas como los cables eléctricos, demasiado fino agota la memoria de la GPU. El pipeline por defecto de Utonia escala las coordenadas por `scale` y luego voxeliza con una grilla de 0.01, así que el tamaño efectivo del vóxel es `0.01 / scale`: con `scale=0.2` y coordenadas en metros, eso equivale a 5 cm, lo que conserva casi todos los puntos de un levantamiento aéreo típico.
- **Rellena con ceros los canales faltantes.** Muchos datasets LiDAR no tienen RGB. Usa ceros para `color` y considera comparar con y sin normales estimadas.
- **Haz un probe antes del fine-tuning.** Un linear probe toma minutos y te dice en qué encoder y escala invertir.
- **Vigila la memoria.** El fine-tuning completo de PTv3 sobre tiles grandes consume mucha memoria; divide los tiles en partes más pequeñas, congela las primeras etapas o usa gradient checkpointing.
- **Reproduce a escala con Pointcept.** Para entrenamiento multi-GPU, las configuraciones oficiales y los data loaders están en el código de Pointcept, al que ambos proyectos remiten para el preentrenamiento y la reproducción.

## Conclusión

Los modelos fundacionales para nubes de puntos convierten la segmentación semántica de "diseñar y entrenar una red" en "elegir un encoder y adaptarlo". Sonata y Utonia te dan encoders Point Transformer V3 preentrenados con una interfaz sencilla: entra un dict, salen features. Con unas pocas docenas de líneas de PyTorch puedes llevar sus features jerárquicas a cada punto, agregar una cabeza de tamaño lazy y entrenarla ya sea como un linear probe barato o como un fine-tuning completo con tasas de aprendizaje diferenciadas. PointNet++ sigue siendo la forma más clara de entender el aprendizaje basado en puntos y un baseline necesario, pero medir ambos con tus propios tiles, especialmente con pocas etiquetas, te dirá rápidamente si un modelo fundacional tiene lugar en tu pipeline LiDAR. Solo recuerda revisar la licencia no comercial de los pesos antes de distribuir.

## Referencias

- [Repositorio de Sonata en GitHub (facebookresearch/sonata)](https://github.com/facebookresearch/sonata)
- [Sonata: Self-Supervised Learning of Reliable Point Representations (arXiv 2503.16429)](https://arxiv.org/abs/2503.16429)
- [Repositorio de Utonia en GitHub (pointcept/utonia)](https://github.com/pointcept/utonia)
- [Pesos de Utonia en Hugging Face (Pointcept/Utonia)](https://huggingface.co/Pointcept/Utonia)
- [Utonia: Toward One Encoder for All Point Clouds (arXiv 2603.03283)](https://arxiv.org/abs/2603.03283)
- [Código de Pointcept](https://github.com/Pointcept/Pointcept)
