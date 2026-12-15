---
author: Obed Macallums
pubDatetime: 2025-12-29T10:00:00Z
title: "Registro de nubes de puntos con Open3D: una guía completa"
featured: true
draft: false
tags:
  - python
  - open3d
  - point-cloud
  - 3d
  - icp
  - registration
description: "Una guía completa sobre el registro de nubes de puntos con Open3D en Python. Aprende sobre ICP (Iterative Closest Point), el registro global con RANSAC y descriptores FPFH, y cómo construir un pipeline de registro completo para alinear datos 3D."
translationOf: "point-cloud-registration-open3d"
sourceHash: "37d93b11dc0b31af8f05a35da68551343b0f0878d39033ea076c2220bd03abcd"
translatedAt: "2026-12-15T01:51:35.768Z"
---

El **registro de nubes de puntos** es el proceso de alinear dos o más nubes de puntos en un sistema de coordenadas común. Es una tarea fundamental en la visión por computadora 3D, con aplicaciones que van desde la reconstrucción 3D hasta la navegación autónoma. En esta guía exploramos cómo realizar el registro de nubes de puntos con la biblioteca **Open3D** en Python.

## Tabla de contenidos

## ¿Qué es el registro de nubes de puntos?

El registro de nubes de puntos consiste en encontrar la transformación óptima (rotación y traslación) que alinea una nube de puntos **origen** (source) con una nube de puntos **destino** (target). Este proceso es esencial en muchas aplicaciones:

- **Reconstrucción 3D**: combinar múltiples escaneos tomados desde distintos puntos de vista
- **SLAM (Simultaneous Localization and Mapping)**: mapeo en tiempo real para robótica
- **Vehículos autónomos**: procesamiento de datos LiDAR para la navegación
- **Imágenes médicas**: alinear tomografías (CT) y resonancias (MRI) para el diagnóstico
- **Patrimonio cultural**: preservación digital de artefactos históricos
- **Control de calidad**: comparar piezas fabricadas con modelos CAD

El problema de registro puede formularse como encontrar una matriz de transformación **T** que minimice la distancia entre los puntos correspondientes de las nubes de puntos origen y destino.

## Tipos de registro

Los métodos de registro suelen dividirse en dos categorías:

### Registro local

Los métodos de registro local requieren una **buena alineación inicial** entre las nubes de puntos. Refinan esa estimación inicial para lograr una alineación precisa. El algoritmo más común es **ICP (Iterative Closest Point)**.

**Características:**
- Convergencia rápida cuando se parte de una buena pose inicial
- Alineación de alta precisión
- Puede fallar si la alineación inicial es mala (mínimos locales)

### Registro global

Los métodos de registro global **no requieren una alineación inicial**. Pueden alinear nubes de puntos desde posiciones iniciales arbitrarias, pero normalmente producen resultados menos precisos.

**Características:**
- Funciona sin conocimiento previo de la alineación
- Más robusto ante desalineaciones iniciales grandes
- Se usa como inicialización para el registro local

**Pipeline típico:** registro global → refinamiento local (ICP)

## Requisitos previos e instalación

### Instalar Open3D

```bash
pip install open3d
```

### Imports necesarios

```python
import open3d as o3d
import numpy as np
import copy
```

## Cargar y preparar las nubes de puntos

Antes del registro, necesitamos cargar y preprocesar nuestras nubes de puntos:

```python
import open3d as o3d
import numpy as np
import copy

# Cargar las nubes de puntos
source = o3d.io.read_point_cloud("source.ply")
target = o3d.io.read_point_cloud("target.ply")

print(f"Source points: {len(source.points)}")
print(f"Target points: {len(target.points)}")

# Visualizar el estado inicial
def draw_registration_result(source, target, transformation):
    """Visualiza el resultado del registro con nubes de puntos coloreadas."""
    source_temp = copy.deepcopy(source)
    target_temp = copy.deepcopy(target)
    source_temp.paint_uniform_color([1, 0.706, 0])      # Naranja
    target_temp.paint_uniform_color([0, 0.651, 0.929])  # Azul
    source_temp.transform(transformation)
    o3d.visualization.draw_geometries([source_temp, target_temp])

# Visualización inicial (transformación identidad)
draw_registration_result(source, target, np.identity(4))
```

## Registro local con ICP

El algoritmo **Iterative Closest Point (ICP)** es el método más utilizado para el registro local. Open3D ofrece varias variantes de ICP.

### Métricas de evaluación

Antes de ejecutar ICP, veamos cómo evaluar la calidad del registro:

```python
# Definir la distancia máxima de correspondencia
threshold = 0.02

# Transformación inicial (alineación aproximada)
trans_init = np.asarray([[0.862, 0.011, -0.507, 0.5],
                         [-0.139, 0.967, -0.215, 0.7],
                         [0.487, 0.255, 0.835, -1.4],
                         [0.0, 0.0, 0.0, 1.0]])

# Evaluar la alineación inicial
evaluation = o3d.pipelines.registration.evaluate_registration(
    source, target, threshold, trans_init)

print(f"Fitness: {evaluation.fitness:.4f}")
print(f"Inlier RMSE: {evaluation.inlier_rmse:.4f}")
```

**Explicación de las métricas:**
- **Fitness**: proporción de correspondencias inlier respecto al total de puntos del destino (mayor es mejor, máximo 1.0)
- **Inlier RMSE**: raíz del error cuadrático medio de las correspondencias inlier (menor es mejor)

### ICP punto a punto

La variante más simple de ICP minimiza la distancia entre los puntos correspondientes:

```python
# ICP punto a punto
reg_p2p = o3d.pipelines.registration.registration_icp(
    source, target, threshold, trans_init,
    o3d.pipelines.registration.TransformationEstimationPointToPoint())

print("Point-to-Point ICP Result:")
print(f"Fitness: {reg_p2p.fitness:.4f}")
print(f"Inlier RMSE: {reg_p2p.inlier_rmse:.4f}")
print("Transformation matrix:")
print(reg_p2p.transformation)

# Visualizar el resultado
draw_registration_result(source, target, reg_p2p.transformation)
```

### ICP punto a plano

El ICP punto a plano minimiza la distancia de los puntos a los planos tangentes en los puntos correspondientes. Converge más rápido que el ICP punto a punto, pero requiere vectores normales:

```python
# Estimar las normales si no existen
source.estimate_normals(
    o3d.geometry.KDTreeSearchParamHybrid(radius=0.1, max_nn=30))
target.estimate_normals(
    o3d.geometry.KDTreeSearchParamHybrid(radius=0.1, max_nn=30))

# ICP punto a plano
reg_p2l = o3d.pipelines.registration.registration_icp(
    source, target, threshold, trans_init,
    o3d.pipelines.registration.TransformationEstimationPointToPlane())

print("Point-to-Plane ICP Result:")
print(f"Fitness: {reg_p2l.fitness:.4f}")
print(f"Inlier RMSE: {reg_p2l.inlier_rmse:.4f}")

draw_registration_result(source, target, reg_p2l.transformation)
```

### ICP con criterios de convergencia personalizados

Puedes controlar el número de iteraciones y los umbrales de convergencia:

```python
# Criterios de convergencia personalizados
reg_p2l = o3d.pipelines.registration.registration_icp(
    source, target, threshold, trans_init,
    o3d.pipelines.registration.TransformationEstimationPointToPlane(),
    o3d.pipelines.registration.ICPConvergenceCriteria(
        max_iteration=2000,
        relative_fitness=1e-6,
        relative_rmse=1e-6))

print(f"Final Fitness: {reg_p2l.fitness:.4f}")
print(f"Final RMSE: {reg_p2l.inlier_rmse:.6f}")
```

### ICP con color

Cuando las nubes de puntos tienen información de color, el Colored ICP puede lograr una alineación más precisa al usar tanto la geometría como la información fotométrica:

```python
# Colored ICP (requiere nubes de puntos con color)
voxel_radius = [0.04, 0.02, 0.01]
max_iter = [50, 30, 14]
current_transformation = trans_init

# Colored ICP multiescala
for scale in range(3):
    iter_count = max_iter[scale]
    radius = voxel_radius[scale]

    # Submuestrear las nubes de puntos
    source_down = source.voxel_down_sample(radius)
    target_down = target.voxel_down_sample(radius)

    # Estimar las normales
    source_down.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius * 2, max_nn=30))
    target_down.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius * 2, max_nn=30))

    # Aplicar Colored ICP
    result = o3d.pipelines.registration.registration_colored_icp(
        source_down, target_down, radius, current_transformation,
        o3d.pipelines.registration.TransformationEstimationForColoredICP(),
        o3d.pipelines.registration.ICPConvergenceCriteria(
            relative_fitness=1e-6,
            relative_rmse=1e-6,
            max_iteration=iter_count))

    current_transformation = result.transformation
    print(f"Scale {scale}: Fitness={result.fitness:.4f}, RMSE={result.inlier_rmse:.6f}")

print("\nFinal Colored ICP Transformation:")
print(current_transformation)
```

## Registro global

Los métodos de registro global encuentran la alineación sin requerir una transformación inicial. Son esenciales cuando la pose inicial es desconocida.

### Extracción de descriptores FPFH

Los **Fast Point Feature Histograms (FPFH)** son descriptores de 33 dimensiones que capturan propiedades geométricas locales. Permiten encontrar correspondencias entre nubes de puntos:

```python
def preprocess_point_cloud(pcd, voxel_size):
    """Submuestrea, estima las normales y calcula los descriptores FPFH."""

    # Submuestrear
    print(f":: Downsample with voxel size {voxel_size:.3f}")
    pcd_down = pcd.voxel_down_sample(voxel_size)

    # Estimar las normales
    radius_normal = voxel_size * 2
    print(f":: Estimate normals with search radius {radius_normal:.3f}")
    pcd_down.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius_normal, max_nn=30))

    # Calcular los descriptores FPFH
    radius_feature = voxel_size * 5
    print(f":: Compute FPFH features with search radius {radius_feature:.3f}")
    pcd_fpfh = o3d.pipelines.registration.compute_fpfh_feature(
        pcd_down,
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius_feature, max_nn=100))

    return pcd_down, pcd_fpfh
```

### Preparar el conjunto de datos

```python
def prepare_dataset(source, target, voxel_size):
    """Prepara las nubes de puntos origen y destino para el registro global."""

    source_down, source_fpfh = preprocess_point_cloud(source, voxel_size)
    target_down, target_fpfh = preprocess_point_cloud(target, voxel_size)

    return source_down, target_down, source_fpfh, target_fpfh

# Preparar el conjunto de datos
voxel_size = 0.05  # Ajústalo según la escala de tus datos
source_down, target_down, source_fpfh, target_fpfh = prepare_dataset(
    source, target, voxel_size)

print(f"Source downsampled to {len(source_down.points)} points")
print(f"Target downsampled to {len(target_down.points)} points")
print(f"FPFH feature dimension: {source_fpfh.dimension()}")
```

### Registro global basado en RANSAC

RANSAC muestrea iterativamente correspondencias de puntos a partir del emparejamiento de descriptores FPFH y valida las transformaciones:

```python
def execute_global_registration(source_down, target_down,
                                source_fpfh, target_fpfh, voxel_size):
    """Ejecuta el registro global basado en RANSAC."""

    distance_threshold = voxel_size * 1.5
    print(f":: RANSAC registration with distance threshold {distance_threshold:.3f}")

    result = o3d.pipelines.registration.registration_ransac_based_on_feature_matching(
        source_down, target_down, source_fpfh, target_fpfh,
        mutual_filter=True,
        max_correspondence_distance=distance_threshold,
        estimation_method=o3d.pipelines.registration.TransformationEstimationPointToPoint(False),
        ransac_n=3,
        checkers=[
            o3d.pipelines.registration.CorrespondenceCheckerBasedOnEdgeLength(0.9),
            o3d.pipelines.registration.CorrespondenceCheckerBasedOnDistance(distance_threshold)
        ],
        criteria=o3d.pipelines.registration.RANSACConvergenceCriteria(100000, 0.999))

    return result

# Ejecutar el registro global
result_ransac = execute_global_registration(
    source_down, target_down, source_fpfh, target_fpfh, voxel_size)

print("Global Registration Result:")
print(f"Fitness: {result_ransac.fitness:.4f}")
print(f"Inlier RMSE: {result_ransac.inlier_rmse:.4f}")
print(f"Correspondences: {len(result_ransac.correspondence_set)}")

draw_registration_result(source, target, result_ransac.transformation)
```

### Fast Global Registration (FGR)

FGR es una alternativa más rápida a RANSAC que usa optimización en lugar de muestreo exhaustivo:

```python
def execute_fast_global_registration(source_down, target_down,
                                     source_fpfh, target_fpfh, voxel_size):
    """Ejecuta Fast Global Registration (FGR)."""

    distance_threshold = voxel_size * 0.5
    print(f":: Fast global registration with distance threshold {distance_threshold:.3f}")

    result = o3d.pipelines.registration.registration_fgr_based_on_feature_matching(
        source_down, target_down, source_fpfh, target_fpfh,
        o3d.pipelines.registration.FastGlobalRegistrationOption(
            maximum_correspondence_distance=distance_threshold))

    return result

# Ejecutar FGR
result_fgr = execute_fast_global_registration(
    source_down, target_down, source_fpfh, target_fpfh, voxel_size)

print("Fast Global Registration Result:")
print(f"Fitness: {result_fgr.fitness:.4f}")
print(f"Inlier RMSE: {result_fgr.inlier_rmse:.4f}")

draw_registration_result(source, target, result_fgr.transformation)
```

## Pipeline de registro completo

Aquí tienes un pipeline completo que combina el registro global y el local para lograr una alineación robusta:

```python
import open3d as o3d
import numpy as np
import copy

def draw_registration_result(source, target, transformation):
    """Visualiza el resultado del registro."""
    source_temp = copy.deepcopy(source)
    target_temp = copy.deepcopy(target)
    source_temp.paint_uniform_color([1, 0.706, 0])
    target_temp.paint_uniform_color([0, 0.651, 0.929])
    source_temp.transform(transformation)
    o3d.visualization.draw_geometries([source_temp, target_temp])

def preprocess_point_cloud(pcd, voxel_size):
    """Submuestrea y calcula los descriptores FPFH."""
    pcd_down = pcd.voxel_down_sample(voxel_size)

    radius_normal = voxel_size * 2
    pcd_down.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius_normal, max_nn=30))

    radius_feature = voxel_size * 5
    pcd_fpfh = o3d.pipelines.registration.compute_fpfh_feature(
        pcd_down,
        o3d.geometry.KDTreeSearchParamHybrid(radius=radius_feature, max_nn=100))

    return pcd_down, pcd_fpfh

def global_registration(source_down, target_down, source_fpfh, target_fpfh, voxel_size):
    """Realiza el registro global con RANSAC."""
    distance_threshold = voxel_size * 1.5

    result = o3d.pipelines.registration.registration_ransac_based_on_feature_matching(
        source_down, target_down, source_fpfh, target_fpfh,
        mutual_filter=True,
        max_correspondence_distance=distance_threshold,
        estimation_method=o3d.pipelines.registration.TransformationEstimationPointToPoint(False),
        ransac_n=3,
        checkers=[
            o3d.pipelines.registration.CorrespondenceCheckerBasedOnEdgeLength(0.9),
            o3d.pipelines.registration.CorrespondenceCheckerBasedOnDistance(distance_threshold)
        ],
        criteria=o3d.pipelines.registration.RANSACConvergenceCriteria(100000, 0.999))

    return result

def local_refinement(source, target, initial_transformation, voxel_size):
    """Refina el registro con ICP punto a plano."""
    distance_threshold = voxel_size * 0.4

    # Asegurar que las normales estén calculadas en las nubes de puntos originales
    source.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=voxel_size * 2, max_nn=30))
    target.estimate_normals(
        o3d.geometry.KDTreeSearchParamHybrid(radius=voxel_size * 2, max_nn=30))

    result = o3d.pipelines.registration.registration_icp(
        source, target, distance_threshold, initial_transformation,
        o3d.pipelines.registration.TransformationEstimationPointToPlane(),
        o3d.pipelines.registration.ICPConvergenceCriteria(max_iteration=200))

    return result

def register_point_clouds(source_path, target_path, voxel_size=0.05):
    """
    Pipeline de registro completo.

    Args:
        source_path: Ruta al archivo de la nube de puntos origen
        target_path: Ruta al archivo de la nube de puntos destino
        voxel_size: Tamaño de vóxel para el submuestreo (ajústalo según la escala de los datos)

    Returns:
        transformation: Matriz de transformación de 4x4
        metrics: Diccionario con los valores de fitness y RMSE
    """
    # Cargar las nubes de puntos
    print("Loading point clouds...")
    source = o3d.io.read_point_cloud(source_path)
    target = o3d.io.read_point_cloud(target_path)

    print(f"Source: {len(source.points)} points")
    print(f"Target: {len(target.points)} points")

    # Paso 1: Preprocesamiento
    print("\n--- Preprocessing ---")
    source_down, source_fpfh = preprocess_point_cloud(source, voxel_size)
    target_down, target_fpfh = preprocess_point_cloud(target, voxel_size)

    # Paso 2: Registro global
    print("\n--- Global Registration (RANSAC) ---")
    result_global = global_registration(
        source_down, target_down, source_fpfh, target_fpfh, voxel_size)
    print(f"Global registration fitness: {result_global.fitness:.4f}")
    print(f"Global registration RMSE: {result_global.inlier_rmse:.4f}")

    # Paso 3: Refinamiento local
    print("\n--- Local Refinement (ICP) ---")
    result_icp = local_refinement(
        source, target, result_global.transformation, voxel_size)
    print(f"ICP refinement fitness: {result_icp.fitness:.4f}")
    print(f"ICP refinement RMSE: {result_icp.inlier_rmse:.6f}")

    # Resultado final
    print("\n--- Final Transformation Matrix ---")
    print(result_icp.transformation)

    # Visualizar
    draw_registration_result(source, target, result_icp.transformation)

    return result_icp.transformation, {
        "fitness": result_icp.fitness,
        "rmse": result_icp.inlier_rmse
    }

# Ejemplo de uso
if __name__ == "__main__":
    transformation, metrics = register_point_clouds(
        "source.ply",
        "target.ply",
        voxel_size=0.05
    )

    print(f"\nFinal metrics: Fitness={metrics['fitness']:.4f}, RMSE={metrics['rmse']:.6f}")
```

## Elegir los parámetros adecuados

### Tamaño de vóxel

El tamaño de vóxel es crucial y debe elegirse en función de tus datos:

| Escala de la nube de puntos | Tamaño de vóxel | Caso de uso de ejemplo |
|-------------------|------------|------------------|
| Milímetros | 0.001 - 0.01 | Escaneo de objetos pequeños |
| Centímetros | 0.01 - 0.05 | Escenas de interiores |
| Metros | 0.05 - 0.5 | LiDAR en exteriores |
| Gran escala | 0.5 - 2.0 | Mapeo a escala de ciudad |

### Umbral de distancia

- **Registro global**: `voxel_size * 1.5` (más permisivo)
- **Refinamiento local**: `voxel_size * 0.4` (más estricto)

### Parámetros de RANSAC

- **max_iteration**: valores más altos (100000+) para resultados más precisos
- **confidence**: 0.999 es un buen valor por defecto
- **ransac_n**: mínimo 3 puntos para estimar la transformación

## Problemas comunes y soluciones

### Resultados de registro deficientes

1. **Revisa la estimación de normales**: asegúrate de que las normales estén orientadas correctamente
2. **Ajusta el tamaño de vóxel**: si es demasiado grande se puede perder detalle; si es demasiado pequeño, puede haber ruido
3. **Aumenta las iteraciones de RANSAC**: para los casos difíciles

### Rendimiento lento

1. **Aumenta el tamaño de vóxel**: menos puntos = procesamiento más rápido
2. **Usa FGR en lugar de RANSAC**: en general es más rápido
3. **Reduce max_iteration**: sacrificas precisión a cambio de velocidad

### Mínimos locales

1. **Usa primero el registro global**: proporciona una mejor inicialización
2. **Prueba varias inicializaciones**: ejecuta ICP desde distintos puntos de partida
3. **Usa Colored ICP**: las restricciones fotométricas adicionales ayudan

## Conclusión

El registro de nubes de puntos es una operación fundamental en la visión por computadora 3D. Open3D ofrece un conjunto completo de herramientas tanto para el registro global como para el local:

- **Variantes de ICP** (punto a punto, punto a plano, con color) para una alineación local precisa
- **Descriptores FPFH** para un emparejamiento de correspondencias robusto
- **RANSAC y FGR** para el registro global sin alineación inicial

El flujo de trabajo típico combina el registro global para la alineación inicial, seguido de un refinamiento con ICP para obtener resultados precisos. Al entender las fortalezas y los parámetros de cada método, puedes construir pipelines de registro robustos para diversas aplicaciones, desde la reconstrucción 3D hasta la navegación autónoma.

Para más información, consulta la [documentación de registro de Open3D](https://www.open3d.org/docs/release/tutorial/pipelines/index.html).
