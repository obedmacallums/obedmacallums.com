---
author: Obed Macallums
pubDatetime: 2026-06-01T10:00:00Z
title: "Procesamiento de nubes de puntos con PDAL"
featured: false
draft: false
tags:
  - pdal
  - python
  - point-cloud
  - lidar
  - geospatial
  - las
description: "Una introducción práctica a PDAL (Point Data Abstraction Library) para procesar nubes de puntos LiDAR. Aprende el modelo de pipelines, ejecuta filtros desde la línea de comandos y con JSON, e integra PDAL con Python y NumPy."
translationOf: "pdal-point-clouds"
sourceHash: "e1f78d50f2a24ea8540678bc94e2a0439ecfa1c617e5b9c97abb7d81d483c55d"
translatedAt: "2026-12-15T12:59:33.696Z"
---

**PDAL** (Point Data Abstraction Library) es una biblioteca de código abierto para traducir y procesar datos de nubes de puntos. Si ya trabajas con formatos como **.LAS** y **.LAZ**, PDAL es el siguiente paso natural cuando necesitas construir flujos de procesamiento repetibles: reproyectar coordenadas, eliminar valores atípicos, clasificar el terreno o convertir entre decenas de formatos. En este artículo exploramos el modelo de pipelines de PDAL, sus herramientas de línea de comandos y cómo usarlo desde Python.

## Tabla de contenidos

## ¿Qué es PDAL?

PDAL es una biblioteca de C++ (con interfaz de línea de comandos y bindings para Python) diseñada en torno a una idea simple pero poderosa: el procesamiento de nubes de puntos como un **pipeline** de etapas. Permite leer y escribir más de 30 formatos —entre ellos LAS, LAZ, PLY, E57, COPC y texto— y ofrece un amplio catálogo de filtros para operaciones geométricas y estadísticas.

Con frecuencia se compara con otras dos herramientas que quizá ya conozcas:

- **laspy**: excelente para la lectura y escritura de bajo nivel de archivos LAS/LAZ en Python, pero no es un framework de procesamiento.
- **Open3D**: enfocado en geometría 3D, registro y visualización.

PDAL ocupa un lugar distinto: se especializa en la **traducción de formatos** y en **flujos de procesamiento por lotes**, lo que lo convierte en el GDAL del mundo de las nubes de puntos.

## Instalación

La forma recomendada de instalar PDAL junto con sus bindings para Python es mediante Conda, que se encarga de las dependencias nativas por ti:

```bash
# Install PDAL and the Python bindings via conda-forge
conda install -c conda-forge pdal python-pdal
```

Los bindings para Python también están disponibles en PyPI, pero ten en cuenta que requieren una instalación previa de PDAL en tu sistema:

```bash
# Requires the PDAL native library to be installed first
pip install pdal
```

Puedes verificar la instalación y revisar las etapas disponibles con:

```bash
pdal --version
pdal --drivers   # List available readers, filters, and writers
```

## Concepto central: el pipeline

Todo en PDAL gira en torno al **pipeline**, una secuencia ordenada de etapas por la que fluyen los puntos:

```text
readers  →  filters  →  writers
```

- Los **readers** cargan puntos desde una fuente (p. ej., `readers.las`).
- Los **filters** transforman, clasifican o eliminan puntos (p. ej., `filters.reprojection`).
- Los **writers** guardan los puntos procesados en un destino (p. ej., `writers.las`).

Un pipeline se describe de forma declarativa en **JSON**. Esto hace que los flujos de trabajo sean reproducibles, se puedan versionar y sean fáciles de compartir.

## Uso de la CLI

Antes de escribir pipelines completos, la interfaz de línea de comandos te permite inspeccionar y convertir archivos rápidamente.

Inspecciona los metadatos y el encabezado de un archivo:

```bash
pdal info input.laz
```

Obtén estadísticas resumidas de cada dimensión:

```bash
pdal info --stats input.laz
```

Convierte entre formatos; el comando `translate` construye un pipeline simple por ti:

```bash
# Convert LAZ to LAS
pdal translate input.laz output.las
```

Ejecuta un pipeline completo definido en un archivo JSON:

```bash
pdal pipeline pipeline.json
```

## Pipelines en JSON

Un pipeline puede ser tan simple como una lista de cadenas de etapas. El siguiente pipeline lee un archivo LAS y lo vuelve a escribir como LAZ comprimido:

```json
{
  "pipeline": [
    "input.las",
    {
      "type": "writers.las",
      "filename": "output.laz",
      "compression": "laszip"
    }
  ]
}
```

Cuando necesitas más control, cada etapa se convierte en un objeto con un `type` y sus opciones. Este es un pipeline que lee un archivo, aplica un filtro y escribe el resultado:

```json
{
  "pipeline": [
    {
      "type": "readers.las",
      "filename": "input.laz"
    },
    {
      "type": "filters.range",
      "limits": "Classification[2:2]"
    },
    {
      "type": "writers.las",
      "filename": "ground_only.laz",
      "compression": "laszip"
    }
  ]
}
```

En este ejemplo, `filters.range` conserva solo los puntos cuyo valor de `Classification` es igual a `2` (el código ASPRS para terreno), lo que produce un archivo que contiene únicamente los puntos de terreno.

## Filtros comunes

PDAL incluye un amplio conjunto de filtros. Estos son algunos de los más útiles en el trabajo diario con nubes de puntos.

### Reproyección

Transforma coordenadas de un sistema de referencia espacial a otro:

```json
{
  "type": "filters.reprojection",
  "in_srs": "EPSG:4326",
  "out_srs": "EPSG:32633"
}
```

### Recorte

Conserva solo los puntos dentro de un cuadro delimitador o polígono:

```json
{
  "type": "filters.crop",
  "bounds": "([500000, 500500], [4500000, 4500500])"
}
```

### Submuestreo

Reduce la densidad de puntos conservando un punto representativo por vóxel, algo útil para acelerar el procesamiento posterior:

```json
{
  "type": "filters.voxelcenternearestneighbor",
  "cell": 1.0
}
```

### Eliminación de valores atípicos

Detecta y marca los valores atípicos estadísticos y luego descártalos:

```json
[
  {
    "type": "filters.outlier",
    "method": "statistical",
    "mean_k": 8,
    "multiplier": 2.0
  },
  {
    "type": "filters.range",
    "limits": "Classification![7:7]"
  }
]
```

La etapa `filters.outlier` marca los puntos de ruido con la clasificación `7`; el `filters.range` siguiente los elimina.

### Clasificación del terreno

Clasifica los puntos de terreno con el Simple Morphological Filter (SMRF):

```json
{
  "type": "filters.smrf"
}
```

## Uso de PDAL desde Python

Los bindings para Python te permiten ejecutar pipelines de forma programática y acceder a los resultados como **arrays estructurados de NumPy**, lo que hace que PDAL encaje de forma natural con el stack científico de Python.

```python
import pdal
import json

# Define the pipeline as a Python dict
pipeline_def = {
    "pipeline": [
        {
            "type": "readers.las",
            "filename": "input.laz"
        },
        {
            "type": "filters.outlier",
            "method": "statistical",
            "mean_k": 8,
            "multiplier": 2.0
        }
    ]
}

# Create and execute the pipeline
pipeline = pdal.Pipeline(json.dumps(pipeline_def))
count = pipeline.execute()
print(f"Processed {count} points")

# Access the results as NumPy arrays
arrays = pipeline.arrays
points = arrays[0]

print(f"Available dimensions: {points.dtype.names}")
print(f"First point X, Y, Z: {points['X'][0]}, {points['Y'][0]}, {points['Z'][0]}")
```

Como `points` es un array estructurado de NumPy, puedes calcular estadísticas, filtrar dimensiones o pasar los datos directamente a otras bibliotecas:

```python
import numpy as np

# Compute the elevation range
z = points["Z"]
print(f"Min Z: {z.min():.2f}, Max Z: {z.max():.2f}, Mean Z: {z.mean():.2f}")
```

## Ejemplo práctico

Combinemos varias etapas en un flujo de trabajo realista de principio a fin. El siguiente pipeline lee un archivo LAZ, lo reproyecta a una zona UTM, elimina los valores atípicos estadísticos, clasifica el terreno y escribe el resultado limpio de nuevo en LAZ:

```json
{
  "pipeline": [
    {
      "type": "readers.las",
      "filename": "raw_scan.laz"
    },
    {
      "type": "filters.reprojection",
      "in_srs": "EPSG:4326",
      "out_srs": "EPSG:32633"
    },
    {
      "type": "filters.outlier",
      "method": "statistical",
      "mean_k": 8,
      "multiplier": 2.0
    },
    {
      "type": "filters.range",
      "limits": "Classification![7:7]"
    },
    {
      "type": "filters.smrf"
    },
    {
      "type": "writers.las",
      "filename": "cleaned_scan.laz",
      "compression": "laszip"
    }
  ]
}
```

Ejecútalo con un solo comando:

```bash
pdal pipeline workflow.json
```

Este tipo de flujo de trabajo declarativo es justo donde PDAL brilla: el mismo archivo JSON se puede aplicar a cientos de teselas, guardar en el control de versiones y compartir con tu equipo.

## Conclusión

PDAL ofrece un framework robusto e independiente del formato para procesar datos de nubes de puntos. Su modelo de pipelines convierte flujos de trabajo LiDAR complejos en recetas declarativas y reproducibles, mientras que las herramientas de línea de comandos hacen que la inspección y la conversión rápidas sean muy sencillas. Combinado con los bindings para Python y NumPy, PDAL se integra sin problemas en los pipelines de análisis de datos.

Si solo necesitas leer y escribir archivos LAS/LAZ, una biblioteca más ligera como `laspy` puede ser suficiente; para geometría 3D y registro, `Open3D` es una mejor opción. Pero cuando tu tarea es **traducir formatos** o **construir flujos de procesamiento repetibles** a gran escala, PDAL es la herramienta preferida para trabajar con datos LiDAR y de nubes de puntos.
