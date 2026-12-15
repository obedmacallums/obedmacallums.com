---
author: Obed Macallums
pubDatetime: 2025-01-14T15:22:00Z
modDatetime: 2025-01-14T15:22:00Z
title: "Introducción a Pandas"
featured: false
draft: false
tags:
  - python
  - pandas
description: "Una introducción fácil de seguir a la biblioteca Pandas para la manipulación de datos en Python."
translationOf: "introduction-to-pandas"
sourceHash: "a7df8e1b57ffa82bf858a1ab0c36a996b9bb60d10943d09f94eb46a05b98c5fa"
translatedAt: "2026-12-15T06:45:59.426Z"
---

Pandas es una de las bibliotecas más populares y potentes de Python para la manipulación, el análisis y la limpieza de datos. Este tutorial ofrece una introducción fácil de seguir a la biblioteca Pandas, que abarca desde la instalación hasta el uso básico. Al terminar este artículo, tendrás una comprensión sólida de cómo trabajar con Pandas en tu próximo proyecto de datos.

## Tabla de contenidos

## ¿Qué es Pandas?

Pandas es una biblioteca de Python de código abierto que ofrece estructuras de datos y herramientas de análisis de datos de alto rendimiento y fáciles de usar. Está construida sobre NumPy y se utiliza con frecuencia en tareas de ciencia de datos, machine learning y análisis estadístico.

Algunas de las características clave de Pandas son:

- Objeto **DataFrame** para manejar datos tabulares con ejes etiquetados
- Manejo integrado de datos faltantes y limpieza
- Capacidades intuitivas de alineación y remodelación de datos
- Potente funcionalidad de group-by para resumir y agregar
- Manipulaciones de datos específicas para series temporales

## Instalar Pandas

Si todavía no has instalado Pandas, puedes hacerlo con un simple comando:

```bash
pip install pandas
```

Como alternativa, si usas [Anaconda](https://www.anaconda.com/), Pandas suele venir incluido por defecto. Para actualizarlo, puedes ejecutar:

```bash
conda install pandas
```

## Estructuras de datos clave en Pandas

Pandas ofrece principalmente dos estructuras de datos para la manipulación de datos:

1. **Series**: un arreglo unidimensional etiquetado capaz de contener cualquier tipo de dato.
2. **DataFrame**: una estructura de datos bidimensional etiquetada con columnas que pueden tener distintos tipos de datos (el objeto de Pandas más utilizado).

Ejemplo de cómo crear una Series y un DataFrame sencillos:

```python
import pandas as pd

# Creating a Series
my_series = pd.Series([10, 20, 30], name="my_series")
print(my_series)

# Creating a DataFrame
data = {
    "Name": ["Alice", "Bob", "Charlie"],
    "Age": [25, 30, 35],
    "City": ["New York", "Paris", "London"]
}
df = pd.DataFrame(data)
print(df)
```

## Operaciones básicas

Una vez que tienes un DataFrame, puedes realizar diversas operaciones sobre él:

```python
# Access columns
print(df["Name"])

# Access rows by label (loc) or integer location (iloc)
print(df.loc[0])      # By index label
print(df.iloc[0])     # By index position

# Describe data (provides basic statistics)
print(df.describe())

# Sort by column
sorted_df = df.sort_values(by="Age", ascending=False)
print(sorted_df)
```

Pandas también admite operaciones vectorizadas, lo que significa que puedes aplicar operaciones aritméticas o lógicas sobre columnas completas sin escribir bucles:

```python
df["Age_plus_ten"] = df["Age"] + 10
print(df)
```

## Lectura y escritura de datos

Pandas facilita la lectura y escritura de diversos formatos de archivo. Al trabajar con conjuntos de datos grandes, puedes optimizar el rendimiento procesando los datos por fragmentos o usando técnicas eficientes en memoria:

- **Uso de chunksize**: al leer archivos grandes, usa el parámetro `chunksize` para cargar los datos en porciones manejables.

```python
chunk_iter = pd.read_csv("large_data.csv", chunksize=1000)
for chunk in chunk_iter:
    # Process each chunk
    print(chunk.head())
```

- **Optimización de tipos de datos**: convierte las columnas a tipos de datos adecuados para ahorrar memoria. Por ejemplo, convierte enteros a `int32` o `int8` cuando sea posible:

```python
df["column"] = df["column"].astype("int32")
```

Pandas facilita la lectura y escritura de diversos formatos de archivo:

### Leer archivos CSV

```python
import pandas as pd

df_csv = pd.read_csv("data.csv")  # Reads a local CSV file
print(df_csv.head())
```

### Leer archivos de Excel

```python
df_excel = pd.read_excel("data.xlsx", sheet_name="Sheet1")
print(df_excel.head())
```

### Escribir en CSV

```python
df.to_csv("output.csv", index=False)
```

### Escribir en Excel

```python
df.to_excel("output.xlsx", index=False, sheet_name="MyData")
```

## Limpieza y manipulación de datos

Pandas ofrece una amplia variedad de métodos para limpiar y manipular tus datos:

- **Manejo de datos faltantes**: `df.dropna()`, `df.fillna()`
- **Filtrado**: `df[df["Age"] > 25]`
- **Agrupación (Group By)**: `df.groupby("City").mean()`
- **Combinación (merge)**: `pd.merge(df1, df2, on="id")`
- **Concatenación**: `pd.concat([df1, df2])`
- **Tablas dinámicas**: `df.pivot_table(values="Age", index="City")`

Ejemplo de cómo eliminar filas con datos faltantes:

```python
df_clean = df.dropna()
```

Ejemplo de cómo rellenar valores faltantes con un valor por defecto:

```python
df_filled = df.fillna(0)
```

```python
df_filled = df.fillna(0)
```

## Filtrar datos

Pandas permite filtrar datos de varias maneras. Estos son algunos ejemplos:

### Filtrar filas según los valores de una columna

```python
# Filter rows where Age is greater than 30
filtered_df = df[df["Age"] > 30]
print(filtered_df)
```

### Filtrar con múltiples condiciones

```python
# Filter rows where Age is greater than 25 and City is 'New York'
filtered_df = df[(df["Age"] > 25) & (df["City"] == "New York")]
print(filtered_df)
```

### Uso del método `isin`

```python
# Filter rows where City is either 'New York' or 'Paris'
filtered_df = df[df["City"].isin(["New York", "Paris"])]
print(filtered_df)
```

### Filtrar con el método `query`

```python
# Using query to filter rows
filtered_df = df.query("Age > 25 and City == 'London'")
print(filtered_df)
```

## Conclusión

Pandas es una biblioteca potente y versátil que simplifica enormemente la manipulación, el análisis y la limpieza de datos en Python. Comprender los fundamentos de Series, DataFrame y las operaciones comunes como leer, escribir y limpiar datos te pondrá en el camino hacia un análisis de datos exitoso. Con Pandas, puedes abordar desde tareas sencillas hasta transformaciones complejas de forma eficiente y al estilo de Python.

Como siguientes pasos, considera explorar la [documentación de Pandas](https://pandas.pydata.org/docs/) para profundizar tus conocimientos. También puedes intentar aplicar lo aprendido trabajando en proyectos del mundo real, como analizar conjuntos de datos de [Kaggle](https://www.kaggle.com/) o crear visualizaciones personalizadas con Pandas y Matplotlib.
