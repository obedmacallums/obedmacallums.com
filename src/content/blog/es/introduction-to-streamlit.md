---
author: Obed Macallums
pubDatetime: 2025-06-15T16:30:00Z
modDatetime: 2025-06-15T16:30:00Z
title: "Introducción a Streamlit"
featured: true
draft: false
tags:
  - python
  - streamlit
  - web-development
  - data-science
description: "Una introducción fácil de seguir a Streamlit para crear aplicaciones web interactivas en Python."
translationOf: "introduction-to-streamlit"
sourceHash: "3de1512587fd693a0c58b8d549d317aaf44334758b756883ca6534574671e21d"
translatedAt: "2026-12-15T06:45:59.426Z"
---

Streamlit es una biblioteca de Python revolucionaria que transforma la manera en que los científicos de datos y desarrolladores crean aplicaciones web. Este tutorial ofrece una introducción fácil de seguir a Streamlit, que abarca desde la instalación hasta la creación de tu primera aplicación interactiva. Al terminar este artículo, tendrás una comprensión sólida de cómo usar Streamlit para convertir tus scripts de Python en aplicaciones web atractivas y fáciles de compartir.

## Tabla de contenidos

## ¿Qué es Streamlit?

Streamlit es un framework de Python de código abierto que hace increíblemente sencillo crear y compartir aplicaciones web atractivas y personalizadas para proyectos de machine learning y ciencia de datos. Permite construir aplicaciones web interactivas con solo unas pocas líneas de código Python, sin necesidad de saber HTML, CSS ni JavaScript.

Algunas de las características clave de Streamlit son:

- **API sencilla** para crear widgets y diseños interactivos
- **Actualizaciones en tiempo real** mientras editas tu script de Python
- **Compatibilidad integrada** con bibliotecas populares de ciencia de datos como Pandas, Matplotlib y Plotly
- **Despliegue sencillo** para compartir tus aplicaciones con otras personas
- **Mecanismos de caché** para mejorar el rendimiento con conjuntos de datos grandes

## Instalar Streamlit

Instalar Streamlit es muy sencillo con pip:

```bash
pip install streamlit
```

Para verificar la instalación y ver una aplicación de demostración, ejecuta:

```bash
streamlit hello
```

Esto abrirá una ventana del navegador con la aplicación de demostración de Streamlit, que muestra varias de sus funciones y capacidades.

## Tu primera aplicación con Streamlit

Vamos a crear una aplicación sencilla de "Hello World" con Streamlit. Crea un nuevo archivo de Python llamado `app.py`:

```python
import streamlit as st

# Set page title
st.title("My First Streamlit App")

# Add some text
st.write("Hello, World!")

# Add a slider
age = st.slider("How old are you?", 0, 130, 25)
st.write("You are", age, "years old")

# Add a text input
name = st.text_input("What's your name?")
if name:
    st.write(f"Hello, {name}!")
```

Para ejecutar tu aplicación, guarda el archivo y ejecuta:

```bash
streamlit run app.py
```

¡Tu navegador se abrirá automáticamente para mostrar tu aplicación web interactiva!

## Componentes principales de Streamlit

Streamlit ofrece una variedad de componentes para construir aplicaciones interactivas:

### Visualización de texto y datos

```python
import streamlit as st
import pandas as pd

# Display text with different formats
st.title("Main Title")
st.header("Header")
st.subheader("Subheader")
st.text("Plain text")
st.markdown("**Bold text** and *italic text*")

# Display data
data = {"Name": ["Alice", "Bob", "Charlie"], "Age": [25, 30, 35]}
df = pd.DataFrame(data)
st.dataframe(df)  # Interactive dataframe
st.table(df)      # Static table
```

### Widgets de entrada

```python
# Various input widgets
text_input = st.text_input("Enter some text")
number = st.number_input("Pick a number", min_value=0, max_value=100)
date = st.date_input("Pick a date")
option = st.selectbox("Choose an option", ["Option 1", "Option 2", "Option 3"])
multi_select = st.multiselect("Choose multiple", ["A", "B", "C", "D"])
checkbox = st.checkbox("Check me out")
```

### Carga de archivos

```python
uploaded_file = st.file_uploader("Choose a CSV file", type="csv")
if uploaded_file is not None:
    df = pd.read_csv(uploaded_file)
    st.write(df)
```

## Crear aplicaciones de datos interactivas

Streamlit brilla al construir aplicaciones basadas en datos. Este es un ejemplo de una aplicación sencilla de exploración de datos:

```python
import streamlit as st
import pandas as pd
import matplotlib.pyplot as plt

st.title("Data Explorer")

# File upload
uploaded_file = st.file_uploader("Upload a CSV file", type="csv")

if uploaded_file is not None:
    # Read data
    df = pd.read_csv(uploaded_file)

    # Display basic info
    st.subheader("Dataset Overview")
    st.write(f"Shape: {df.shape}")
    st.write(df.head())

    # Column selection for visualization
    st.subheader("Data Visualization")
    columns = df.select_dtypes(include=['float64', 'int64']).columns.tolist()

    if len(columns) >= 2:
        x_axis = st.selectbox("Select X-axis", columns)
        y_axis = st.selectbox("Select Y-axis", columns)

        # Create plot
        fig, ax = plt.subplots()
        ax.scatter(df[x_axis], df[y_axis])
        ax.set_xlabel(x_axis)
        ax.set_ylabel(y_axis)
        st.pyplot(fig)
```

## Diseño y estilo

Streamlit ofrece varias opciones para organizar el diseño de tu aplicación:

### Columnas

```python
col1, col2, col3 = st.columns(3)

with col1:
    st.header("Column 1")
    st.write("Content for column 1")

with col2:
    st.header("Column 2")
    st.write("Content for column 2")

with col3:
    st.header("Column 3")
    st.write("Content for column 3")
```

### Barra lateral

```python
# Add widgets to sidebar
st.sidebar.header("Settings")
filter_option = st.sidebar.selectbox("Filter by", ["All", "Category A", "Category B"])
min_value = st.sidebar.slider("Minimum value", 0, 100, 10)
```

### Contenedores y pestañas

```python
# Using containers
container = st.container()
with container:
    st.write("This is inside a container")

# Using tabs
tab1, tab2, tab3 = st.tabs(["Tab 1", "Tab 2", "Tab 3"])

with tab1:
    st.write("Content for tab 1")

with tab2:
    st.write("Content for tab 2")

with tab3:
    st.write("Content for tab 3")
```

## Caché para mejorar el rendimiento

Cuando trabajas con conjuntos de datos grandes o cálculos costosos, la caché de Streamlit puede mejorar significativamente el rendimiento:

```python
@st.cache_data
def load_data(file_path):
    """Load data with caching to improve performance"""
    return pd.read_csv(file_path)

@st.cache_data
def expensive_computation(data):
    """Cache expensive computations"""
    # Some heavy computation, e.g. summary statistics
    processed_data = data.describe()
    return processed_data

# Usage
df = load_data("large_dataset.csv")
result = expensive_computation(df)
```

## Opciones de despliegue

Streamlit ofrece varias formas de desplegar tus aplicaciones:

### Streamlit Community Cloud

1. Sube tu código a un repositorio de GitHub
2. Visita [share.streamlit.io](https://share.streamlit.io)
3. Conecta tu cuenta de GitHub y selecciona tu repositorio
4. ¡Tu aplicación se desplegará automáticamente!

### Despliegue local

Para compartir localmente, simplemente ejecuta:

```bash
streamlit run app.py --server.port 8080
```

### Despliegue con Docker

Crea un `Dockerfile`:

```dockerfile
FROM python:3.9-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

EXPOSE 8501

CMD ["streamlit", "run", "app.py"]
```

## Buenas prácticas

Estas son algunas buenas prácticas para construir aplicaciones con Streamlit:

- **Usa la caché** para operaciones costosas y la carga de datos
- **Organiza tu código** en funciones y módulos para facilitar su mantenimiento
- **Agrega manejo de errores** para que tu aplicación sea más robusta
- **Usa el estado de sesión** para mantener el estado entre reejecuciones cuando sea necesario
- **Prueba tu aplicación** con distintas entradas y casos límite
- **Agrega documentación** y textos de ayuda para orientar a los usuarios

```python
# Example of session state usage
if 'counter' not in st.session_state:
    st.session_state.counter = 0

if st.button('Increment'):
    st.session_state.counter += 1

st.write(f'Counter: {st.session_state.counter}')
```

## Conclusión

Streamlit es una herramienta revolucionaria que democratiza el desarrollo de aplicaciones web para científicos de datos y desarrolladores de Python. Gracias a su API intuitiva y sus potentes funciones, puedes transformar rápidamente tus scripts de análisis de datos en aplicaciones web interactivas y fáciles de compartir. Comprender los fundamentos de los widgets, los diseños, la caché y el despliegue te permitirá construir aplicaciones de datos sofisticadas con un esfuerzo mínimo.

Como próximos pasos, considera explorar la [documentación de Streamlit](https://docs.streamlit.io/) para descubrir funciones avanzadas como los componentes personalizados y las aplicaciones de varias páginas. También podrías intentar construir aplicaciones del mundo real, como dashboards de métricas de negocio, demos de modelos de machine learning o herramientas de exploración de datos para tu dominio específico.
