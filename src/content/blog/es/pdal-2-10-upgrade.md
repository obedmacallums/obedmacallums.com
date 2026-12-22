---
author: Obed Macallums
pubDatetime: 2026-12-22T13:24:58Z
title: "Actualizar pipelines de PDAL a 2.10: qué cambió para los flujos de trabajo en Python"
featured: false
draft: false
tags:
  - pdal
  - point-cloud
  - lidar
  - python
  - gis
description: "Una guía práctica para migrar pipelines de PDAL y los bindings de Python a PDAL 2.10. Aprendan qué cambios pueden alterar sus resultados (vistas vacías, recorte de la altura sobre el suelo, análisis de expresiones, normales), qué nuevas etapas vale la pena adoptar y cómo construir una prueba de regresión que compare los resultados antes y después de la actualización."
translationOf: "pdal-2-10-upgrade"
sourceHash: "9494c298fd42cd698392c2236e6571606a96bbeabb3990d7c7871195b33487a9"
translatedAt: "2026-12-22T13:40:31.340Z"
---

PDAL 2.10.0 salió a principios de 2026. La mayor parte son incorporaciones: nuevos filtros, nuevas opciones y muchas correcciones de errores. Pero algunos cambios afectan comportamientos de los que dependen los pipelines existentes, como la forma en que las vistas de puntos vacías avanzan por un pipeline y cómo se recorta la altura sobre el suelo. Si ejecutan PDAL desde Python, estos cambios aparecen como un resultado distinto en `pipeline.arrays` o como números ligeramente diferentes en sus salidas, no como un error. Esta guía repasa los cambios que importan para los flujos de trabajo en Python, muestra cómo ajustar sus pipelines y construye una pequeña prueba de regresión para que la actualización sea algo que puedan medir en lugar de algo que esperan que funcione.

Este artículo asume que conocen los fundamentos de los pipelines de PDAL de [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/). Todo lo que aparece aquí se verificó contra el código fuente de PDAL en los tags `2.9.0`, `2.9.3` y `2.10.0`. Esa distinción importa porque varias funcionalidades listadas en las notas de 2.10 ya se habían portado a las versiones de parche 2.9.x.

## Tabla de contenidos

## Qué trae PDAL 2.10

Las notas de la versión 2.10.0 agrupan decenas de pull requests. Para quien usa pipelines desde Python, los cambios se dividen en tres grupos:

| Cambio | Dónde aparece por primera vez | Efecto en los pipelines existentes |
| --- | --- | --- |
| Los filtros omiten las vistas vacías | Versiones de parche 2.9.x, refinado en 2.10 | `pipeline.arrays` puede ser una lista vacía |
| `filters.hag_dem` `min_clamp` / `max_clamp` / `class` | Versiones de parche 2.9.x | Los valores negativos de HAG se recortan a aproximadamente cero |
| `filters.smrf` `ground_class` / `other_class`, `class` en `hag_nn` y `hag_delaunay` | Versiones de parche 2.9.x | Ninguno, a menos que los usen |
| `filters.radiusassign` | Versiones de parche 2.9.x | Nueva etapa |
| Correcciones del analizador de expresiones (paréntesis, texto sobrante) | 2.10 | Algunas expresiones se analizan de forma distinta o ahora generan un error |
| Opción `radius` de `filters.normal` | 2.10 | `knn` y `radius` no se pueden combinar |
| Salida de `filters.georeference` etiquetada como `EPSG:4978` | 2.10 | La salida ahora incluye una referencia espacial |
| Bandas de percentiles en `writers.gdal` (`p<N>`) | 2.10 | Nuevos tipos de salida en `binmode` |
| Detección de cambios con `filters.m3c2` | 2.10 | Nueva etapa |
| La versión mínima de GDAL es 3.8 | Versiones de parche 2.9.x | Solo afecta a las compilaciones desde el código fuente |

Si actualizan desde 2.9.3, el primer grupo ya está en su instalación. Si actualizan desde 2.8 o 2.9.0, todo lo que aparece en la tabla es nuevo para ustedes.

## Instalar 2.10 junto a su versión actual

No actualicen en el mismo lugar. Creen un entorno separado para poder ejecutar los mismos pipelines con la versión anterior y la nueva lado a lado:

```bash
# Keep your current environment (e.g. "pdal29") untouched
conda create -n pdal210 -c conda-forge "pdal>=2.10" python-pdal pytest
conda activate pdal210

pdal --version
```

Los bindings de Python se versionan por separado de la biblioteca de C++: `pdal` en PyPI está en 3.5.x y funciona con cualquier biblioteca de PDAL a partir de 2.7. Verifiquen ambas desde Python:

```python
import json
import pathlib

import numpy as np
import pdal

print("python-pdal:", pdal.__version__)
print("PDAL library:", pdal.info.version)

# pdal.info is a SimpleNamespace, not a dict
PDAL_VERSION = (pdal.info.major, pdal.info.minor)
print("Running on PDAL 2.10 or newer:", PDAL_VERSION >= (2, 10))
```

Tengan en cuenta que `pdal.info` es un `types.SimpleNamespace` con los atributos `version`, `major`, `minor` y `patch`, así que `pdal.info["version"]` genera un `TypeError`.

## Paso 1: capturar una línea base antes de actualizar

Necesitan un registro de lo que producen sus pipelines hoy antes de cambiar cualquier cosa. En lugar de guardar los archivos de salida completos, guarden una **huella** de cada resultado: cantidad de puntos, estadísticas por dimensión y el histograma de clasificación. Es lo bastante pequeña como para hacer commit junto a sus pipelines y lo bastante detallada como para detectar los cambios que se describen más abajo.

Comiencen con una función auxiliar que ejecuta un pipeline y siempre devuelve un único arreglo estructurado, incluso cuando PDAL devuelve varias vistas o ninguna:

```python
def run_pipeline(spec):
    """Execute a PDAL pipeline (JSON string) and return one structured array."""
    pipeline = pdal.Pipeline(spec)
    pipeline.execute()

    # A pipeline can return several views (e.g. after filters.splitter),
    # one empty view, or, since the empty-view changes, no view at all.
    arrays = [arr for arr in pipeline.arrays if len(arr) > 0]
    if not arrays:
        return np.zeros(0, dtype=[("X", "f8"), ("Y", "f8"), ("Z", "f8")])
    return np.concatenate(arrays)
```

`pipeline.arrays` se construye a partir de las vistas que devuelve la última etapa: un arreglo estructurado de NumPy por vista. Las vistas de un mismo pipeline comparten una misma estructura de puntos, así que `np.concatenate` funciona con ellas.

Ahora la huella:

```python
FINGERPRINT_DIMS = ("X", "Y", "Z", "Intensity", "HeightAboveGround")


def fingerprint(points):
    """Summarize a structured array so two runs can be compared."""
    summary = {"count": int(len(points)), "dims": {}, "classes": {}}
    if len(points) == 0:
        return summary

    for name in FINGERPRINT_DIMS:
        if name not in points.dtype.names:
            continue
        values = points[name].astype(np.float64)
        summary["dims"][name] = {
            "min": float(values.min()),
            "max": float(values.max()),
            "mean": float(values.mean()),
            "std": float(values.std()),
            "negative": int((values < 0).sum()),
        }

    if "Classification" in points.dtype.names:
        classes, counts = np.unique(points["Classification"], return_counts=True)
        summary["classes"] = {str(int(c)): int(n) for c, n in zip(classes, counts)}

    return summary
```

El contador `negative` está ahí a propósito: es la forma en que van a detectar el cambio en la altura sobre el suelo.

Por último, un script que ejecuta cada pipeline de un directorio y escribe las huellas en un archivo JSON nombrado según la versión de PDAL:

```python
PIPELINE_DIR = pathlib.Path("pipelines")


def capture(pipeline_dir, out_dir=pathlib.Path("baselines")):
    out_dir.mkdir(exist_ok=True)
    results = {}
    for path in sorted(pipeline_dir.glob("*.json")):
        points = run_pipeline(path.read_text())
        results[path.name] = fingerprint(points)
        print(f"{path.name}: {results[path.name]['count']} points")

    out_file = out_dir / f"pdal-{pdal.info.version}.json"
    out_file.write_text(json.dumps(results, indent=2, sort_keys=True))
    return out_file
```

Los pipelines que terminan en un writer igualmente devuelven sus vistas a Python, así que no necesitan quitar los writers. Ejecuten `capture(PIPELINE_DIR)` una vez en el entorno anterior y otra en el nuevo, y tendrán dos archivos para comparar.

## Paso 2: cambios de comportamiento que pueden alterar sus resultados

### Las vistas vacías ya no llegan a los filtros

Este es el cambio con más probabilidades de romper código en Python. En PDAL 2.9.0, `Filter::run` devolvía la vista que recibía aunque estuviera vacía, y algunos filtros fallaban con una entrada vacía (el issue #4769 reportó un segfault después de un reader que no devolvía puntos). A partir de las versiones de parche 2.9.x, y con ajustes en 2.10, `StageRunner::run` **no ejecuta el filtro en absoluto** cuando su entrada tiene cero puntos. El filtro omitido no devuelve vistas, y el registro de depuración indica que el filtro no se aplicó.

Pueden ver el efecto con un filtro de rango que elimina todo, seguido de otro filtro:

```python
INPUT_LAZ = "input.laz"

empty_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": INPUT_LAZ},
        {"type": "filters.range", "limits": "Classification[99:99]"},
        {"type": "filters.outlier", "method": "statistical", "mean_k": 8, "multiplier": 2.0},
    ]
})

empty_pipeline = pdal.Pipeline(empty_spec)
empty_count = empty_pipeline.execute()
print("points:", empty_count, "views:", len(empty_pipeline.arrays))
```

`filters.range` sigue produciendo una vista vacía, pero `filters.outlier` la recibe, se omite y no devuelve nada. Como `filters.outlier` es la última etapa, `pipeline.arrays` es una lista vacía. El código que lee `empty_pipeline.arrays[0]` directamente, que antes funcionaba, ahora genera un `IndexError`. Verifiquen la lista primero:

```python
points = empty_pipeline.arrays[0] if empty_pipeline.arrays else None
print("first view:", None if points is None else len(points))
```

Protejan siempre `arrays[0]`, o usen una función auxiliar como `run_pipeline` de arriba que normalice el resultado. Dos detalles relacionados:

- Si la opción `where` de un filtro no coincide con ningún punto pero la vista en sí no está vacía, el filtro se omite y los puntos no coincidentes pasan sin cambios. Ese caso es seguro.
- Un pipeline cuya última etapa es un **writer** igualmente recibe una vista (vacía), porque los writers no son filtros. `writers.gdal` lanzará `Unable to write GDAL data with no points for output.` a menos que configuren `"allow_empty": true`.

Si procesan tiles por lotes, vale la pena agregar `"allow_empty": true` a los writers de rásteres para los tiles que un filtro de recorte o de rango pueda dejar vacíos.

### La altura sobre el suelo se recorta por defecto

`filters.hag_dem` incorporó las opciones `min_clamp`, `max_clamp`, `nodata_hag` y `class` durante la serie 2.9.x. Aparecen en las notas de 2.10, y es ahí donde las van a notar quienes actualicen desde 2.8 o 2.9.0. El valor por defecto de `min_clamp` es `std::numeric_limits<double>::min()`, y en C++ ese es el **double positivo más pequeño** (alrededor de `2.2e-308`), no el más negativo. El código de recorte es:

```cpp
hag = z - val;
if (val == m_bandNoData)
    hag = m_noDataHeight;
else if (hag < m_minClamp)
    hag = m_minClamp;
else if (hag > m_maxClamp)
    hag = m_maxClamp;
```

Así que, con las opciones por defecto, cada punto por debajo de la superficie del DEM recibe un HAG de aproximadamente cero en lugar de un valor negativo. Si su lógica posterior usa valores negativos de HAG, por ejemplo para marcar ruido bajo o para evaluar la calidad del DTM, configuren `min_clamp` explícitamente:

```json
{
  "type": "filters.hag_dem",
  "raster": "dtm.tif",
  "min_clamp": -1000.0,
  "nodata_hag": 0.0
}
```

El contador `negative` de la huella para `HeightAboveGround` lo muestra de inmediato: la línea base de 2.9.0 tiene un conteo distinto de cero, y la ejecución en 2.10 sin `min_clamp` tiene cero.

La nueva opción `class` (por defecto `2`) también permite que `hag_dem`, `hag_nn` y `hag_delaunay` usen una clase de suelo distinta de la 2 de ASPRS. De forma similar, `filters.smrf` ahora acepta `ground_class` (por defecto `2`), `other_class` (por defecto `1`) y `only_ground` (por defecto `false`). Los valores por defecto reproducen el comportamiento anterior, así que solo los necesitan si su proyecto usa un esquema de clases personalizado:

```json
[
  {
    "type": "filters.smrf",
    "ground_class": 2,
    "other_class": 1,
    "only_ground": true
  },
  {
    "type": "filters.hag_nn",
    "class": 2
  }
]
```

Con `only_ground: true`, SMRF solo escribe la clasificación de los puntos que detecta como suelo y deja intactas las clases de los demás puntos. Esto es útil cuando ejecutan SMRF sobre datos que ya contienen clases de edificios o vegetación.

### El análisis de expresiones es más estricto y está corregido

PDAL 2.10 corrige una regresión del analizador con los paréntesis en las expresiones (#4921). La nueva prueba unitaria verifica que estas tres expresiones seleccionen 4, 4 y 5 puntos de una rampa:

```text
(Y - 25) / 4 < 20
((Y - 25) / 4) < 20
((Y - 25) / 4) <= 20
```

Si esquivaron el error reescribiendo expresiones, pueden volver a la forma natural. El mismo cambio también agrega una verificación de fin de entrada: si queda texto después de una expresión válida, `filters.expression` (y toda etapa que use `where`) ahora falla con un error como `Found 'andsomeextra' following valid expression.` Errores de tipeo que 2.9 ignoraba en silencio, como un `)` suelto o un `&&` mal escrito, ahora detienen el pipeline. Para encontrarlos sin procesar ningún dato, validen todos los pipelines. `pdal pipeline --validate` termina con el código de estado 0 incluso cuando el pipeline no es válido y reporta el resultado como JSON (`"valid": true` o `"valid": false` más un `error_detail`), así que revisen su salida en lugar del código de salida:

```bash
for f in pipelines/*.json; do
  result=$(pdal pipeline --validate "$f" 2>&1)
  echo "$result" | grep -q '"valid": true' || echo "INVALID: $f: $result"
done
```

### Normales por radio

`filters.normal` ahora puede buscar vecinos dentro de un radio fijo en lugar de los k más cercanos. En el código fuente de 2.10, configurar ambas opciones es un error:

```json
{
  "type": "filters.normal",
  "radius": 0.5,
  "always_up": true
}
```

Si configuran `knn` explícitamente y agregan `radius`, la etapa lanza `Cannot set both knn and radius.` El `knn` por defecto de 8 no cuenta como "configurado", así que solo necesitan quitar `knn` si aparece en su JSON. Cuando usan `knn`, el cálculo es el mismo que antes: el filtro sigue solicitando `knn + 1` vecinos, porque el punto de consulta se devuelve como su propio vecino.

### La salida georreferenciada ahora tiene un SRS

`filters.georeference` convierte puntos en el marco del escáner a coordenadas ECEF. En 2.10 también establece la referencia espacial de salida como `EPSG:4978`, para que los writers y las etapas posteriores sepan qué son las coordenadas. El ejemplo oficial todavía pasa `in_srs` explícitamente a la reproyección que sigue, y mantenerlo ahí no hace daño:

```json
[
  {
    "type": "filters.reprojection",
    "in_srs": "EPSG:4978",
    "out_srs": "EPSG:2154+5720"
  }
]
```

## Paso 3: nuevas etapas que vale la pena adoptar

### Rásteres de percentiles con writers.gdal

En 2.10, `writers.gdal` puede escribir bandas de percentiles. Solo funcionan en `binmode` (estadísticas a partir de los puntos dentro de cada celda), así que el writer lanza `Can't output percentiles without 'binmode=true'.` si lo olvidan. Un modelo de altura del dosel construido a partir del percentil 95 es mucho menos sensible a los retornos altos aislados que uno construido con `max`:

```json
{
  "pipeline": [
    {"type": "readers.las", "filename": "normalized.laz"},
    {
      "type": "writers.gdal",
      "filename": "chm.tif",
      "dimension": "HeightAboveGround",
      "resolution": 1.0,
      "binmode": true,
      "output_type": "max,p50,p95",
      "allow_empty": true
    }
  ]
}
```

Los percentiles se escriben después de las estadísticas estándar y se nombran `p50`, `p95`, etc. No se incluyen en `"all"`, deben ser enteros de 0 a 100 y no son compatibles con el modo streaming.

### Actualizaciones basadas en vecinos con filters.radiusassign

`filters.radiusassign` actualiza los puntos de un dominio que tienen al menos un vecino de otro dominio dentro de un radio. Por defecto la búsqueda es en 2D, y pueden limitar la ventana vertical con `max2d_above` / `max2d_below`, o cambiar a 3D con `is3d`. Por ejemplo, para marcar los puntos de suelo a menos de un metro de un edificio:

```json
{
  "type": "filters.radiusassign",
  "src_domain": "Classification[2:2]",
  "reference_domain": "Classification[6:6]",
  "radius": 1.0,
  "max2d_above": 5.0,
  "update_expression": "UserData = 1"
}
```

`radius` debe ser mayor que cero y `update_expression` no puede estar vacío; de lo contrario, la etapa falla durante la inicialización. Tengan en cuenta que al ejemplo de la documentación oficial de la etapa le faltan comas; el JSON de arriba es válido.

### Detección de cambios con filters.m3c2

`filters.m3c2` es nuevo en 2.10. Implementa el algoritmo M3C2 (Lague et al., 2013) para medir distancias 3D entre dos épocas de la misma escena. Necesita tres entradas, en este orden: la nube de referencia, la nube comparada y un conjunto de puntos núcleo. Devuelve solo los puntos núcleo, con siete dimensiones nuevas (`m3c2_distance`, `m3c2_uncertainty`, `m3c2_significant`, `m3c2_std_dev1`, `m3c2_std_dev2`, `m3c2_count1`, `m3c2_count2`).

Primero reduzcan el levantamiento de referencia a puntos núcleo:

```json
{
  "pipeline": [
    "survey_2024.laz",
    {"type": "filters.voxelcenternearestneighbor", "cell": 2.0},
    "cores.laz"
  ]
}
```

Luego ejecuten M3C2 desde Python con tags explícitos, para que el orden de las entradas no sea ambiguo:

```python
m3c2_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": "survey_2024.laz", "tag": "before"},
        {"type": "readers.las", "filename": "survey_2025.laz", "tag": "after"},
        {"type": "readers.las", "filename": "cores.laz", "tag": "cores"},
        {
            "type": "filters.m3c2",
            "inputs": ["before", "after", "cores"],
            "normal_radius": 5.0,
            "cyl_radius": 2.0,
            "cyl_halflen": 5.0,
            "reg_error": 0.05,
        },
    ]
})

cores = run_pipeline(m3c2_spec)
if len(cores) > 0:
    significant = cores[cores["m3c2_significant"] == 1]
    distances = significant["m3c2_distance"]
    print(f"{len(significant)} of {len(cores)} core points changed significantly")
    if len(distances) > 0:
        print(f"Median significant change: {np.nanmedian(distances):.3f} m")
```

`reg_error` es su error de co-registro. Alimenta el intervalo de confianza en `m3c2_uncertainty`, así que configúrenlo con el residuo de su paso de alineación (por ejemplo, de `filters.icp`) en lugar de dejarlo en `0`. Si escriben el resultado en LAS, agreguen `"extra_dims": "all"` a `writers.las` para conservar las siete dimensiones nuevas.

## Paso 4: una prueba de regresión para la actualización

Con las líneas base de ambas versiones, escriban una prueba de pytest que compare las huellas con una tolerancia e informe exactamente qué cambió. Las pequeñas diferencias de punto flotante son esperables después de cualquier actualización de una biblioteca. Lo que quieren detectar es una cantidad de puntos distinta, un histograma de clases que se movió o una estadística que cambió más de lo que explica el ruido.

```python
BASELINE_FILE = pathlib.Path("baselines/pdal-2.9.0.json")
REL_TOL = 1e-6


def compare_fingerprints(old, new, rel_tol=REL_TOL):
    """Return a list of human-readable differences between two fingerprints."""
    problems = []
    if old["count"] != new["count"]:
        problems.append(f"count {old['count']} -> {new['count']}")
    if old["classes"] != new["classes"]:
        problems.append(f"classes {old['classes']} -> {new['classes']}")

    for dim, old_stats in old["dims"].items():
        new_stats = new["dims"].get(dim)
        if new_stats is None:
            problems.append(f"{dim} missing in new output")
            continue
        for key, old_value in old_stats.items():
            new_value = new_stats[key]
            scale = max(abs(old_value), 1.0)
            if abs(new_value - old_value) > rel_tol * scale:
                problems.append(f"{dim}.{key} {old_value} -> {new_value}")
    return problems


def test_pipelines_match_baseline():
    baseline = json.loads(BASELINE_FILE.read_text())
    failures = {}
    for name, old in baseline.items():
        spec = (PIPELINE_DIR / name).read_text()
        new = fingerprint(run_pipeline(spec))
        problems = compare_fingerprints(old, new)
        if problems:
            failures[name] = problems
    assert not failures, json.dumps(failures, indent=2)
```

Para usarla, pongan las funciones auxiliares de este artículo y la prueba en `test_pdal_upgrade.py`, junto a su carpeta `pipelines/`, y luego ejecuten:

```bash
conda activate pdal210
pytest -q test_pdal_upgrade.py
```

Lo más probable es que la primera ejecución falle, y esa es justamente la idea. Cada fallo nombra un pipeline y una métrica. Un conteo de `HeightAboveGround.negative` que bajó a cero significa que necesitan `min_clamp`; un cambio en la cantidad de puntos en un pipeline que termina con un filtro puede deberse al comportamiento de las vistas vacías; y un pipeline que falla durante la ejecución suele indicar una expresión más estricta. Corrijan el pipeline o, si el nuevo resultado es correcto, capturen una nueva línea base con `capture(PIPELINE_DIR)` y hagan commit con una nota que explique por qué cambiaron los números.

Ejecutar esta prueba en CI con cada actualización de dependencias (por ejemplo, en un job de GitHub Actions usando un tile de muestra pequeño) convierte las futuras actualizaciones, como las versiones de parche 2.10.x, en una verificación de rutina.

## Conclusión

PDAL 2.10 es una versión sólida, y la mayoría de los pipelines funcionan sin cambios. Los cambios que requieren atención son fáciles de pasar por alto porque no generan errores: los filtros se omiten con vistas vacías, así que el código en Python puede recibir una lista `arrays` vacía; `filters.hag_dem` recorta las alturas negativas a aproximadamente cero a menos que configuren `min_clamp`; y el analizador de expresiones ahora rechaza el texto sobrante que las versiones anteriores ignoraban. Varios de estos llegaron en versiones de parche 2.9.x, así que incluso una actualización menor puede cambiar sus resultados.

La forma más segura de actualizar es tratarlo como un experimento: instalen 2.10 en un entorno separado, tomen la huella de la salida de cada pipeline antes y después, y dejen que una prueba de regresión les diga qué cambió. Una vez que sus pipelines pasen, vale la pena echarles un vistazo a las nuevas etapas: rásteres de percentiles en `writers.gdal`, actualizaciones basadas en vecinos con `filters.radiusassign` y detección de cambios con M3C2 para levantamientos LiDAR de varias épocas.

## Referencias

- [Notas de la versión de PDAL 2.10.0 (GitHub)](https://github.com/PDAL/PDAL/releases/tag/2.10.0)
- [PDAL 2.10.0 en NewReleases](https://newreleases.io/project/github/PDAL/PDAL/release/2.10.0)
- [Código fuente de PDAL (GitHub)](https://github.com/PDAL/PDAL)
- [Bindings de Python para PDAL (GitHub)](https://github.com/PDAL/python)
- [pdal en PyPI](https://pypi.org/project/pdal/)
- [Documentación de PDAL: referencia de etapas](https://pdal.io/en/latest/stages/index.html)
- [Issue #4769: segfault en las etapas posteriores cuando el reader no devuelve puntos](https://github.com/PDAL/PDAL/issues/4769)
- [Pull request #4774: proteger los filtros contra las vistas vacías](https://github.com/PDAL/PDAL/pull/4774)
