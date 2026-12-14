---
author: Obed Macallums
pubDatetime: 2026-08-16T10:00:00Z
title: "COPC: Cloud Optimized Point Clouds para transmitir LiDAR en streaming"
featured: false
draft: false
tags:
  - copc
  - point-cloud
  - lidar
  - geospatial
  - pdal
  - python
  - las
description: "Una guía práctica de COPC (Cloud Optimized Point Cloud), el formato basado en LAZ 1.4 que permite transmitir enormes conjuntos de datos LiDAR por HTTP sin descargarlos. Aprende su estructura interna, cómo crear archivos COPC con PDAL y Untwine, cómo consultarlos de forma remota desde Python y cómo se compara con el formato EPT de Entwine."
translationOf: "copc-cloud-optimized-point-clouds"
sourceHash: "27100fbf7e99b1f92791a2f284a6bc6b77b92f683e9a6d1426ae7b4f6a125a40"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Tienes un archivo **.LAZ** de 50 GB guardado en un bucket de S3. Un usuario quiere inspeccionar una sola manzana de la ciudad. Con un archivo LAZ común no hay forma de evitarlo: descargas los 50 GB, los descomprimes y descartas el 99.99% de los puntos. **COPC** (Cloud Optimized Point Cloud) resuelve exactamente este problema, y lo hace sin inventar un formato nuevo: un archivo COPC sigue siendo un archivo LAZ perfectamente válido. En este artículo vemos cómo funciona internamente, cómo producir y consumir archivos COPC con PDAL y Python, y cómo se relaciona con el formato EPT de Entwine, más antiguo.

## Tabla de contenidos

## El problema de las nubes de puntos en la nube

Formatos como [.LAS y .LAZ](/posts/las-laz-format) se diseñaron cuando las nubes de puntos vivían en discos locales. LAZ comprime de maravilla —a menudo un 80% menos que LAS—, pero la compresión por sí sola no hace que un archivo sea *utilizable* a través de una red. Los bytes de un archivo LAZ convencional están dispuestos en el orden en que los produjo el sensor o el software de procesamiento, sin ninguna relación entre la posición de un punto en el archivo y su posición en el espacio.

Eso tiene dos consecuencias:

- **Sin acceso espacial**: para encontrar los puntos dentro de un bounding box tienes que leer todos los puntos.
- **Sin nivel de detalle**: para dibujar una vista general aproximada del conjunto de datos igual tienes que leer todos los puntos.

El mundo ráster resolvió esto hace años con **COG** (Cloud Optimized GeoTIFF): mantener el mismo formato, reorganizar los bytes internamente, agregar un índice y dejar que los clientes obtengan solo los rangos de bytes que necesitan mediante HTTP range requests. COPC es esa misma idea aplicada a LiDAR.

## ¿Qué es COPC?

**COPC** es una especificación abierta publicada en 2021 por [Hobu, Inc.](https://hobu.co), el mismo grupo detrás de [PDAL](/posts/pdal-point-clouds). Su definición es notablemente compacta:

> Un archivo COPC es un archivo LAZ 1.4 que almacena datos de puntos organizados en un octree agrupado, descrito por un VLR en el encabezado del archivo.

De esa definición se desprenden dos propiedades, y ambas importan:

1. **Sigue siendo un archivo LAZ.** Cualquier lector capaz de manejar LAZ 1.4 con chunks de tamaño variable puede leer un archivo `.copc.laz` de forma secuencial y obtener todos los puntos, ignorando por completo el octree. No hay una ruta alternativa que mantener ni una segunda copia de tus datos.
2. **Es un único archivo.** El índice vive dentro del archivo, no a su lado. Un objeto en un bucket, una URL, una sola cosa que versionar y cachear.

Como el índice del octree registra el offset exacto en bytes y el tamaño de cada nodo, un cliente que *sí* entiende COPC puede emitir HTTP range requests solo para los nodos que cubren el área y la resolución que le interesan. Sin servidor de teselas, sin base de datos, sin servicio de preprocesamiento: basta con un archivo estático detrás de HTTP simple.

## Anatomía de un archivo COPC

La especificación define tres requisitos estrictos que distinguen un archivo COPC organizado de un archivo LAZ 1.4 común.

### Point Data Record Format 6, 7 u 8

Un archivo COPC **debe** contener únicamente los ASPRS LAS Point Data Record Formats **6, 7 u 8**. Estos son los formatos de LAS 1.4: el PDRF 6 es el formato base, el 7 agrega RGB y el 8 agrega RGB más infrarrojo cercano. Los PDRF más antiguos (0–5) no están permitidos, lo que mantiene simples a los lectores y garantiza características modernas como 256 valores de clasificación y la numeración extendida de retornos.

### El VLR `info`

| User ID | Record ID | Tamaño |
| ------- | --------- | ---- |
| `copc`  | `1`       | 160 bytes |

El VLR `info` **debe** existir y **debe** ser el primer VLR del archivo, comenzando en el offset de byte **375**, justo después del encabezado de LAS 1.4. Esa posición fija es deliberada: un cliente puede obtener el encabezado y todo el descriptor del índice en una sola range request pequeña antes de decidir qué más descargar.

Sus 160 bytes describen el octree:

```c
struct CopcInfo
{
  // Coordenadas reales (sin escalar) del centro del octree
  double center_x;
  double center_y;
  double center_z;

  // Distancia perpendicular desde el centro a cualquier lado del nodo raíz
  double halfsize;

  // Espacio entre puntos en el nodo raíz.
  // Este valor se reduce a la mitad en cada nivel del octree
  double spacing;

  // Offset en el archivo de la primera página de jerarquía, y su tamaño en bytes
  uint64_t root_hier_offset;
  uint64_t root_hier_size;

  // Mínimo y máximo de GPSTime
  double gpstime_minimum;
  double gpstime_maximum;

  // Debe ser 0
  uint64_t reserved[11];
};
```

El campo `spacing` es lo que hace posibles las consultas por nivel de detalle. El nodo raíz contiene una muestra dispersa de todo el conjunto de datos con puntos separados aproximadamente `spacing` unidades; cada nivel hacia abajo reduce esa distancia a la mitad. Así, la resolución disponible en el nivel *n* es `spacing / 2ⁿ`, y un cliente que quiere una resolución de 1 metro simplemente deja de descender al llegar a ese nivel.

### El VLR `hierarchy`

| User ID | Record ID |
| ------- | --------- |
| `copc`  | `1000`    |

El VLR `hierarchy` también **debe** existir. Almacena el octree en sí como una o más *páginas*, de modo que las jerarquías grandes se puedan obtener de forma incremental en lugar de todas a la vez. Cada nodo se identifica con una `VoxelKey`:

```c
struct VoxelKey
{
  // Un valor < 0 indica una VoxelKey inválida
  int32_t level;
  int32_t x;
  int32_t y;
  int32_t z;
}
```

Y cada entrada de una página de jerarquía ocupa exactamente 32 bytes:

```c
struct Entry
{
  // Clave del octree de los datos a los que corresponde esta entrada
  VoxelKey key;

  // Offset absoluto al chunk de datos si pointCount > 0.
  // Offset absoluto a una página de jerarquía hija si pointCount es -1.
  // 0 si pointCount es 0.
  uint64_t offset;

  // Tamaño del chunk de datos en bytes (comprimido) si pointCount > 0.
  // Tamaño de la página de jerarquía si pointCount es -1.
  // 0 si pointCount es 0.
  int32_t byteSize;

  // Si > 0, el número de puntos en el chunk de datos.
  // Si -1, la información de este nodo vive en otra página de jerarquía.
  // Si 0, no existen datos de puntos para esta clave (los hijos aún pueden tener datos).
  int32_t pointCount;
}
```

Como cada entrada ocupa exactamente 32 bytes, el número de entradas de una página es simplemente `page_size / 32`. El caso `pointCount == -1` es el mecanismo de paginación: en lugar de un chunk de puntos, el offset apunta a otra página de jerarquía, que el lector descarga solo si necesita descender por esa rama.

En conjunto, la ruta de lectura es: obtener los bytes 0–535 para tener el encabezado y el VLR `info` → obtener la página de jerarquía raíz → recorrer el octree en memoria, descartando los nodos fuera de tus límites o por debajo de tu resolución objetivo → emitir range requests exactamente para los chunks que quedan → descomprimir cada chunk con LASzip.

## Crear archivos COPC

### Con PDAL

Si ya usas pipelines de PDAL, producir COPC es un cambio de una línea: reemplaza `writers.las` por `writers.copc`.

```json
[
  "input.laz",
  {
    "type": "writers.copc",
    "filename": "output.copc.laz"
  }
]
```

El writer acepta múltiples entradas, así que puedes combinar un directorio de teselas en un solo archivo COPC en una sola pasada:

```json
[
  "tile_001.laz",
  "tile_002.laz",
  "tile_003.laz",
  {
    "type": "writers.copc",
    "filename": "merged.copc.laz"
  }
]
```

Vale la pena conocer dos opciones. `forward` conserva campos del encabezado del archivo de origen; en particular los valores de escala y offset, que casi siempre quieres mantener para que la precisión no se degrade silenciosamente:

```json
{
  "type": "writers.copc",
  "filename": "output.copc.laz",
  "forward": "all"
}
```

Y `a_srs` define la referencia espacial de la salida si la entrada no tiene una.

Recuerda que COPC requiere PDRF 6, 7 u 8. Si tu origen es un archivo LAS 1.2 más antiguo con PDRF 3, el writer se encarga de la conversión, pero los atributos que solo existen en los formatos más nuevos tomarán valores por defecto.

Puedes encadenar cualquiera de los filtros vistos en el [artículo sobre PDAL](/posts/pdal-point-clouds) antes de escribir; un pipeline de producción realista suele limpiar y reproyectar antes de indexar:

```json
{
  "pipeline": [
    {
      "type": "readers.las",
      "filename": "raw_scan.laz"
    },
    {
      "type": "filters.reprojection",
      "out_srs": "EPSG:3857"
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
      "type": "writers.copc",
      "filename": "web_ready.copc.laz",
      "forward": "all"
    }
  ]
}
```

Reproyectar a **EPSG:3857** es una elección común aquí precisamente porque la mayoría de los visores web esperan Web Mercator.

### Con Untwine

El writer de PDAL construye el octree en memoria, lo que se vuelve un problema a medida que crecen los conjuntos de datos. Para construcciones realmente masivas —de cientos de millones a miles de millones de puntos— Hobu ofrece [Untwine](https://github.com/hobuinc/untwine), un constructor de COPC dedicado y out-of-core que puede indexar cualquier cosa que PDAL sea capaz de leer:

```bash
conda install -c conda-forge untwine

untwine -i some_directory_of_input_files -o output.copc.laz
```

Untwine tiene licencia GPLv3, algo que conviene contrastar con los requisitos de tu proyecto. Como regla general: usa `writers.copc` cuando el trabajo cabe holgadamente en la RAM y lo quieres dentro de un pipeline existente, y Untwine cuando no es así.

### Inspección y validación

`pdal info` funciona con archivos COPC como con cualquier otro, y los metadatos mostrarán los VLR de COPC:

```bash
pdal info output.copc.laz
pdal info --stats output.copc.laz
```

La comprobación visual más rápida es [viewer.copc.io](https://viewer.copc.io): arrastra el archivo a la página, o indícale una URL, y lo renderiza directamente en el navegador.

## Leer COPC de forma remota

Aquí es donde el formato se gana su nombre. Las dos herramientas siguientes obtienen **solo** los bytes que necesitan; ninguna descarga el archivo.

### Con PDAL

`readers.copc` acepta rutas remotas: HTTP, AWS, Google, Azure y Dropbox:

```json
[
  {
    "type": "readers.copc",
    "filename": "https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz",
    "bounds": "([636800, 637200], [850700, 851100])"
  },
  {
    "type": "writers.las",
    "filename": "subset.laz"
  }
]
```

Ese pipeline extrae un pequeño vecindario de un conjunto de datos remoto y lo escribe localmente. Las opciones que importan para las lecturas remotas:

- **`bounds`**: la extensión a seleccionar, en 2 o 3 dimensiones. Si se omite, se usa todo el conjunto de datos.
- **`polygon`**: un polígono de recorte en WKT, opcionalmente seguido de `/` y una referencia espacial. Se puede especificar más de una vez, en cuyo caso los polígonos se tratan como un único multipolígono.
- **`resolution`**: limita qué niveles de la pirámide se descargan, en las unidades de los datos. Este es el control del nivel de detalle: si lo fijas en `2.0`, el lector deja de descender cuando los puntos están separados unas 2 unidades. Por defecto no hay límite.
- **`requests`**: número de hilos de trabajo que emiten solicitudes HTTP. El valor por defecto es `15`. Más no es automáticamente mejor: una conexión rápida puede descargar datos más rápido de lo que PDAL puede procesarlos, lo que solo infla el uso de memoria.

Combinar `resolution` con `bounds` es el caso habitual para el trabajo interactivo: un vistazo aproximado a un área específica cuesta apenas unas cuantas range requests:

```json
{
  "type": "readers.copc",
  "filename": "https://example.com/city.copc.laz",
  "bounds": "([500000, 501000], [4500000, 4501000])",
  "resolution": 2.0
}
```

### Con laspy

[laspy](/posts/las-laz-format) incluye un `CopcReader` dedicado. Requiere el backend **lazrs** y el paquete `requests` para fuentes HTTP:

```bash
pip install laspy[lazrs] requests
```

Abrir un archivo remoto y consultar un subconjunto espacial:

```python
import numpy as np
from laspy import Bounds, CopcReader

url = "https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz"

with CopcReader.open(url) as reader:
    # El encabezado está disponible de inmediato: en este punto solo se
    # han transferido unos cuantos cientos de bytes
    print(f"Total points in file: {reader.header.point_count}")
    print(f"Bounds: {reader.header.mins} to {reader.header.maxs}")

    # Construir una consulta que cubra el cuadrante inferior izquierdo
    sizes = reader.header.maxs - reader.header.mins
    query_bounds = Bounds(
        mins=reader.header.mins,
        maxs=reader.header.mins + sizes / 2,
    )
    # Conservar todo el rango vertical
    query_bounds.maxs[2] = reader.header.maxs[2]

    points = reader.query(query_bounds)
    print(f"Points fetched: {len(points)}")
    print(f"That is {len(points) / reader.header.point_count * 100:.2f}% of the file")
```

`query()` recibe tres argumentos opcionales, y cada uno reduce la cantidad de bytes que viajan por la red:

```python
# Solo un subconjunto espacial
points = reader.query(bounds=query_bounds)

# Subconjunto espacial a una resolución objetivo (en unidades de los datos)
points = reader.query(bounds=query_bounds, resolution=1.0)

# Niveles explícitos del octree: el nivel 0 es la vista general más aproximada
points = reader.query(level=0)
points = reader.query(level=range(0, 3))
```

Ten en cuenta que `Bounds` también puede ser 2D; en ese caso se consideran todos los valores de Z:

```python
query_bounds = Bounds(
    mins=reader.header.mins[:2],
    maxs=(reader.header.mins + sizes / 2)[:2],
)
```

A partir de ahí, guardar el resultado es laspy de siempre:

```python
import laspy

new_header = laspy.LasHeader(
    version=reader.header.version,
    point_format=reader.header.point_format,
)
new_header.offsets = reader.header.offsets
new_header.scales = reader.header.scales

with laspy.open("subset.laz", mode="w", header=new_header) as f:
    f.write_points(points)
```

Como los puntos devueltos son un registro consciente de la escala respaldado por NumPy, todo lo que harías normalmente con laspy o NumPy sigue siendo válido: filtrar por clasificación, calcular estadísticas o pasar el arreglo a un modelo como los del [artículo sobre PointNet++](/posts/semantic-segmentation-pointnet-plus-plus).

## Servir COPC por HTTP

No existe un servidor de COPC. Subes el archivo a un almacenamiento de objetos y listo, pero hay dos detalles que deben estar bien o los clientes fallarán silenciosamente.

**Las range requests deben estar soportadas.** S3, Google Cloud Storage, Azure Blob Storage y Cloudflare R2 respetan el encabezado `Range` por defecto. Algunas CDN y proxies inversos no lo hacen, así que verifícalo:

```bash
curl -I -H "Range: bytes=0-374" https://example.com/data.copc.laz
```

Una respuesta correcta devuelve `206 Partial Content` con un encabezado `Content-Range`. Un `200` con el archivo completo significa que las range requests no funcionan, y todos los clientes terminarán descargándolo todo.

**CORS debe permitir el encabezado `Range` y exponer los encabezados de la respuesta**; de lo contrario, los visores basados en el navegador quedan bloqueados aunque `curl` funcione bien. Una configuración CORS mínima para S3:

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range"],
    "ExposeHeaders": ["Content-Range", "Content-Length", "Accept-Ranges"]
  }
]
```

Restringe `AllowedOrigins` a tu dominio real en producción.

Para visualizar en el navegador, [viewer.copc.io](https://viewer.copc.io) acepta una URL directamente y es la forma más rápida de confirmar que un despliegue funciona. Para integrarlo en tu propia aplicación, tanto [Potree](https://github.com/potree/potree) como [loaders.gl](https://loaders.gl/) (que impulsa deck.gl) leen COPC.

## Entwine y EPT: el predecesor

COPC no apareció de la nada. Su organización de datos se basa directamente en **EPT** (Entwine Point Tile), el formato que produce [Entwine](https://github.com/connormanning/entwine), escrito por Connor Manning, también de Hobu. La estructura `VoxelKey` de la especificación COPC es explícitamente el mismo esquema de direccionamiento del octree que usa EPT.

Entwine indexa cualquier cosa que PDAL pueda leer y está pensado para conjuntos de datos de cientos de miles de millones de puntos:

```bash
conda create --yes --name entwine --channel conda-forge entwine
conda activate entwine

entwine build \
    -i https://data.entwine.io/red-rocks.laz \
    -o ~/entwine/red-rocks
```

La diferencia crucial es lo que se obtiene. Entwine escribe un **directorio**: un archivo de metadatos `ept.json` más un árbol de miles —a veces millones— de pequeños archivos de nodos. COPC empaqueta ese mismo octree en un **único archivo**, como datos LAZ con chunks de tamaño variable y la jerarquía en un VLR.

La especificación enumera las diferencias concretas:

- COPC no tiene `ept.json`; esa información vive en el encabezado LAS y en los VLR.
- COPC no ofrece un equivalente de `ept-sources.json`, por lo que actualmente no se admiten metadatos por archivo de origen.
- COPC solo admite el formato de puntos LAZ; EPT también permite disposiciones binarias de puntos.
- Los chunks de COPC almacenan solo datos de puntos como LAZ; los nodos LAZ de EPT son archivos LAZ completos, cada uno con su propio encabezado y VLR.

### ¿Cuál deberías usar?

| | **COPC** | **EPT / Entwine** |
| --- | --- | --- |
| Salida | Un archivo `.copc.laz` | Directorio con muchos archivos |
| Metadatos | Encabezado LAS + VLR | `ept.json` |
| Almacenamiento de puntos | Solo LAZ | LAZ o binario |
| Metadatos de origen | No soportado | `ept-sources.json` |
| Distribución | Copiar un objeto | Sincronizar todo un árbol |
| Caché en CDN | Simple | Muchos objetos que cachear |
| Versionado | Un archivo que versionar | Diffs de directorios |

Para trabajo nuevo, **usa COPC**. Un único archivo es más fácil de mover, cachear, versionar y entender, y el formato cuenta con amplio soporte de herramientas. La adopción lo respalda: las agencias cartográficas nacionales de Canadá, Suecia, Nueva Zelanda y el IGN de Francia han adoptado COPC como formato principal de difusión, y QGIS lo usa como su formato de trabajo listo para renderizar nubes de puntos. Hay herramientas en PDAL, laspy, Potree, LAStools, OpenDroneMap, loaders.gl, FME y Agisoft.

Recurre a EPT cuando ya hayas invertido en él: pipelines existentes, conjuntos de datos existentes o la necesidad de los metadatos por origen que COPC todavía no ofrece. La migración es sencilla cuando decidas dar el paso, ya que PDAL lee EPT de forma nativa:

```json
[
  {
    "type": "readers.ept",
    "filename": "https://na.entwine.io/red-rocks/ept.json"
  },
  {
    "type": "writers.copc",
    "filename": "red-rocks.copc.laz"
  }
]
```

## Limitaciones

COPC no es una respuesta universal, y vale la pena tener claro dónde termina:

- **El soporte de herramientas sigue siendo desigual fuera del ámbito geoespacial.** Los sectores de SIG, nube, infraestructura y patrimonio lo han adoptado, pero los pipelines BIM convencionales —Revit, Navisworks— no leen COPC.
- **Solo PDRF 6/7/8.** Los formatos de puntos LAS más antiguos deben convertirse, y los flujos de trabajo que dependen de particularidades de un PDRF específico deben revisarse.
- **Sin metadatos por origen.** Si necesitas rastrear los puntos hasta la línea de vuelo o el archivo de escaneo original, el `ept-sources.json` de EPT todavía tiene ventaja.
- **Construir el índice cuesta tiempo y memoria.** Es un costo único, pero en conjuntos de datos grandes es real; precisamente por eso existe Untwine.
- **Es un índice, no una mejora de compresión.** Un archivo COPC tiene aproximadamente el tamaño del archivo LAZ equivalente. La ganancia está en los patrones de acceso, no en el almacenamiento.

## Conclusión

COPC es una idea pequeña bien ejecutada. Al reorganizar un archivo LAZ 1.4 en un octree agrupado y describir ese octree en un VLR de 160 bytes en un offset fijo, convierte cualquier servidor de archivos estáticos en un servicio de streaming de nubes de puntos, sin dejar de ser un archivo LAZ válido que las herramientas más antiguas pueden leer de principio a fin.

Si ya trabajas con [LAS y LAZ](/posts/las-laz-format) y procesas datos con [PDAL](/posts/pdal-point-clouds), adoptarlo es un paso realmente pequeño: cambia un writer, sube el resultado y revisa tu configuración de CORS. A cambio obtienes la posibilidad de pasarle a alguien la URL de un conjunto de datos de 50 GB y que abra la parte que le interesa en menos de un segundo.
