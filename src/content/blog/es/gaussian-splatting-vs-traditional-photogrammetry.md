---
author: Obed Macallums
pubDatetime: 2026-02-18T10:00:00Z
title: "Gaussian Splatting vs. fotogrametría tradicional"
featured: false
draft: false
tags:
  - 3d
  - gaussian-splatting
  - photogrammetry
  - point-cloud
  - computer-vision
description: "Una comparación técnica entre 3D Gaussian Splatting y la fotogrametría tradicional. Ambas técnicas reconstruyen escenas 3D a partir de fotografías, pero difieren de forma fundamental en su enfoque, sus fortalezas y sus casos de uso ideales."
translationOf: "gaussian-splatting-vs-traditional-photogrammetry"
sourceHash: "9630b9159bac5a7f00a2989f3f86d43c3a3f4fdf9ef923c91e0e226bafe68a5a"
translatedAt: "2026-12-15T01:51:35.768Z"
---

Ambas técnicas comparten el mismo objetivo: reconstruir una representación 3D de una escena a partir de fotografías. La diferencia está en cómo lo logran.

## Tabla de contenidos

## Fotogrametría tradicional

La fotogrametría tradicional se basa en un pipeline de varias etapas bien definido. El proceso comienza con **Structure from Motion (SfM)**, que analiza un conjunto de fotografías superpuestas para identificar puntos característicos comunes entre las imágenes. Al seguir cómo se desplazan estos puntos entre los distintos puntos de vista, el algoritmo estima simultáneamente la posición 3D de cada punto característico y la posición y orientación de cada cámara. El resultado es una **nube de puntos dispersa**: un esqueleto aproximado de la geometría de la escena junto con los parámetros calibrados de las cámaras.

A partir de ahí entra en juego **Multi-View Stereo (MVS)**. Usando las cámaras calibradas, realiza una correspondencia densa entre todos los pares de imágenes para producir una nube de puntos mucho más densa que captura el detalle fino de las superficies. Esta nube densa se convierte luego en una **malla poligonal** mediante algoritmos de reconstrucción de superficies como la reconstrucción de Poisson o la triangulación de Delaunay. Por último, las fotografías originales se proyectan sobre la malla para generar una **textura** fotorrealista, lo que completa la reconstrucción.

Este pipeline es robusto y reproducible, y sus resultados se pueden usar directamente en herramientas estándar de la industria. Sin embargo, tiene limitaciones notables:

- **Tiempo de procesamiento**: la densificación y la generación de la malla son costosas computacionalmente, sobre todo en escenas exteriores grandes o capturas de alta resolución. Es común que el procesamiento tarde horas.
- **Superficies reflectantes**: los materiales especulares rompen los supuestos de consistencia fotométrica en los que se apoya MVS, lo que produce huecos o ruido en esas zonas.
- **Elementos finos o translúcidos**: las estructuras delgadas como la vegetación, los cables eléctricos o el vidrio no tienen suficiente textura para una correspondencia de puntos confiable, por lo que es difícil o imposible reconstruirlas con fidelidad.

A pesar de estos desafíos, la fotogrametría es una tecnología madura respaldada por décadas de desarrollo, con amplio soporte de software (Agisoft Metashape, RealityCapture, OpenMVG/OpenMVS, COLMAP) y una gran base de usuarios en topografía, arquitectura, arqueología e ingeniería.

## 3D Gaussian Splatting

**3D Gaussian Splatting (3DGS)**, presentado por Kerbl et al. en 2023, adopta un enfoque fundamentalmente distinto. En lugar de construir una malla explícita, representa la escena como una colección de millones de gaussianas 3D semitransparentes: primitivas volumétricas, cada una definida por un pequeño conjunto de parámetros aprendibles:

- **Posición** (media): dónde se ubica la gaussiana en el espacio 3D.
- **Covarianza** (escala + rotación): la forma y orientación del elipsoide, lo que permite que las gaussianas se estiren a lo largo de las superficies o llenen regiones volumétricas.
- **Opacidad**: qué tan transparente u opaca es la gaussiana.
- **Color**: codificado como coeficientes de **armónicos esféricos**, lo que permite una apariencia dependiente de la vista: la misma gaussiana puede verse distinta según el ángulo de observación, capturando de forma natural los brillos especulares y la iridiscencia.

Por lo general, el método se inicializa a partir de una nube de puntos, que suele ser la salida dispersa de SfM, pero que también puede provenir de un **sensor LiDAR**. Usar LiDAR como inicialización ofrece un punto de partida más denso y geométricamente más preciso, lo que puede acelerar la convergencia y mejorar la calidad de la reconstrucción en zonas difíciles de reconstruir solo con imágenes. Tras la inicialización, el método ejecuta un ciclo iterativo de **optimización basada en gradientes**. En cada paso, todas las gaussianas se rasterizan en una imagen 2D desde un punto de vista de entrenamiento conocido, usando un renderizador diferenciable basado en tiles. La diferencia a nivel de píxel entre esta imagen renderizada y la fotografía original se usa para calcular gradientes, que actualizan todos los parámetros de cada gaussiana simultáneamente mediante retropropagación.

Durante el entrenamiento, un mecanismo de **control adaptativo de densidad** divide periódicamente las gaussianas que cubren regiones grandes (para agregar detalle) y elimina las gaussianas con opacidad cercana a cero (para reducir la redundancia). Esto mantiene la representación precisa y eficiente a la vez.

La consecuencia clave de este diseño es la **síntesis de vistas nuevas en tiempo real**: una vez entrenada, la escena se puede renderizar a decenas de cuadros por segundo rasterizando las gaussianas ordenadas con composición alfa, sin ray marching ni inferencia de redes neuronales en el momento del renderizado. Esto hace que 3DGS sea especialmente atractivo para la visualización interactiva, la producción virtual y las experiencias inmersivas. Además, maneja fenómenos visuales complejos como los reflejos y la semitransparencia con más soltura que el texturizado basado en mallas, ya que la opacidad y el color dependiente de la vista son propiedades de primera clase de la representación.

### Formatos de almacenamiento y distribución

Un desafío práctico de 3DGS es el tamaño de los archivos: una escena con millones de gaussianas guardada como un archivo `.ply` estándar puede llegar fácilmente a cientos de megabytes. Esto ha impulsado una ola de formatos comprimidos diseñados para un almacenamiento eficiente y la distribución web:

- **Compressed PLY**: una variante cuantizada simple del formato estándar, que ofrece una reducción de tamaño modesta.
- **SPZ** (liberado como código abierto por Niantic): un formato binario más agresivo, aproximadamente 10× más pequeño que PLY.
- **SOG** (Spatially Ordered Gaussians, de PlayCanvas): codifica los parámetros de las gaussianas como imágenes WebP dentro de un archivo ZIP, logrando una compresión de 15–20×. Está diseñado específicamente para la distribución web.

El ecosistema avanza hacia la estandarización: en 2025, Khronos y OGC anunciaron una propuesta para integrar los Gaussian Splats en el estándar **glTF**, lo que los convertiría en un formato de recursos 3D interoperable de primera clase entre motores y herramientas.

### Más allá de las escenas estáticas

La técnica también se ha expandido más allá de la reconstrucción estática. **4D Gaussian Splatting** extiende la representación para manejar escenas dinámicas: cada gaussiana puede cambiar sus parámetros con el tiempo, lo que permite capturar sujetos en movimiento a tasas de cuadros en tiempo real. Esto abre la puerta a aplicaciones en transmisiones deportivas, video volumétrico y dobles digitales para la producción cinematográfica.

## Precisión geométrica

Aquí es donde la fotogrametría todavía mantiene una ventaja clara.

La fotogrametría construye la geometría mediante **triangulación**, un proceso con fundamento matemático ligado a la geometría física real de la escena. Las mallas y nubes de puntos resultantes tienen una precisión métrica que se puede usar directamente para mediciones, exportación a CAD o integración en flujos de trabajo GIS/BIM.

3DGS optimiza la **fidelidad visual**, no la precisión geométrica. Las gaussianas se posicionan para minimizar el error de renderizado desde puntos de vista conocidos, lo que no garantiza que correspondan con exactitud a la geometría real de las superficies. Esto hace que 3DGS sea menos adecuado para aplicaciones que requieren mediciones precisas o una geometría limpia.

| Criterio | Fotogrametría | 3D Gaussian Splatting |
| --- | --- | --- |
| Precisión geométrica | Alta | Moderada |
| Renderizado en tiempo real | No | Sí |
| Superficies reflectantes | Difícil | Mejor manejo |
| Detalles finos/translúcidos | Difícil | Mejor manejo |
| Integración con CAD/GIS/BIM | Nativa | Limitada |
| Tiempo de procesamiento | Largo | Más rápido |

## Avances recientes en 3DGS

Desde su presentación en 2023, 3DGS ha evolucionado a un ritmo acelerado en varios frentes.

**Extracción de geometría.** Una de las principales debilidades del método original era la falta de una geometría limpia y utilizable. Dos artículos destacados abordan esto directamente. **2DGS** (SIGGRAPH 2024) reemplaza las gaussianas volumétricas 3D por discos 2D planos que se alinean de forma natural con las superficies, lo que permite extraer mallas precisas con mucho menos ruido. **SuGaR** (CVPR 2024) conserva las gaussianas 3D estándar, pero agrega un término de regularización que las obliga a alinearse con la superficie de la escena durante el entrenamiento; luego extrae una malla mediante reconstrucción de Poisson y, opcionalmente, vincula nuevas gaussianas a los triángulos para lograr un renderizado de alta calidad, lo que hace que la escena sea editable y animable.

**Renderizado a gran escala.** **FlashGS** (CVPR 2025) rediseñó el pipeline de rasterización para sostener un rendimiento en tiempo real en escenas exteriores grandes a resolución 4K. **Voyager** toma otro camino: una arquitectura nube-cliente que transmite solo las gaussianas visibles desde el punto de vista actual, logrando una reducción de datos de más de 100× para experiencias móviles a escala de ciudad.

**Integración con modelos generativos.** Métodos como **PSHuman** y **PARTE** combinan 3DGS con modelos de difusión para inferir regiones ocluidas y mejorar el detalle geométrico, algo especialmente útil en la reconstrucción de personas, donde rara vez es posible lograr una cobertura completa con fotos.

**Estandarización.** En agosto de 2025, Khronos y OGC anunciaron una propuesta para agregar los Gaussian Splats al ecosistema **glTF**, lo que marca la transición de artefacto de investigación a formato de intercambio listo para producción.

## ¿Qué sigue?

¿Llegaremos pronto a un único método que ofrezca calidad visual y precisión geométrica al mismo tiempo?

La trayectoria sugiere una convergencia, pero todavía no llegamos ahí. Por ahora, la elección entre técnicas depende de la aplicación:

- **Medición, ingeniería o flujos de trabajo GIS**: la fotogrametría sigue siendo la herramienta adecuada.
- **Visualización, producción virtual o renderizado en tiempo real**: 3DGS ofrece una alternativa convincente.

Los desarrollos más interesantes podrían venir de pipelines híbridos que usen el rigor geométrico de la fotogrametría como inicialización o restricción para la optimización basada en gaussianas.

## Conclusión

Gaussian Splatting y la fotogrametría tradicional son tecnologías complementarias más que competidoras. Cada una sobresale donde la otra tiene dificultades. Comprender sus diferencias fundamentales (geometría basada en triangulación frente a representaciones gaussianas optimizadas visualmente) es esencial para elegir el enfoque adecuado y para anticipar hacia dónde se dirige el campo.
