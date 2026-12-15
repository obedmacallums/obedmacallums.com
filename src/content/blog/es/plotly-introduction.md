---
author: Obed Macallums
pubDatetime: 2025-11-02T14:30:00Z
title: "Introducción a Plotly: visualización interactiva de datos en Python"
featured: false
draft: false
tags:
  - python
  - plotly
  - data-visualization
  - interactive
  - data-science
description: "Una introducción completa a Plotly para Python que cubre la visualización interactiva de datos, los tipos de gráficos, las opciones de personalización y las mejores prácticas. Aprende a crear visualizaciones interactivas impresionantes con Plotly Express y Graph Objects."
translationOf: "plotly-introduction"
sourceHash: "53679bddf5d6e0650c37340ce9e32f9136aece761eea38fbaab448f0c3dbffb9"
translatedAt: "2026-12-15T12:59:33.696Z"
---

**Plotly** es una potente biblioteca de gráficos de código abierto que permite crear gráficos interactivos en línea con calidad de publicación. A diferencia de las bibliotecas de visualización estática, Plotly crea gráficos interactivos en los que los usuarios pueden hacer zoom, desplazarse y pasar el cursor para explorar los datos en detalle. En esta guía, exploraremos los fundamentos de Plotly y aprenderemos a crear visualizaciones interactivas y atractivas en Python.

## Tabla de contenidos

## ¿Qué es Plotly?

Plotly es una biblioteca de visualización de datos que admite más de 40 tipos de gráficos distintos, incluidos gráficos científicos, gráficos 3D, gráficos estadísticos, gráficos financieros, mapas y más. Está construida sobre la biblioteca de JavaScript de código abierto Plotly.js, por lo que todos los gráficos son interactivos de forma predeterminada.

### Características principales

- **Interactividad**: Todos los gráficos son interactivos, con zoom, desplazamiento, tooltips al pasar el cursor y eventos de clic
- **Atractivo por defecto**: Gráficos de aspecto profesional con una configuración mínima
- **Basado en la web**: Los gráficos se pueden incrustar en aplicaciones web y notebooks de Jupyter, o guardarse como HTML
- **Múltiples APIs**: Ofrece una interfaz de alto nivel (Plotly Express) y una de bajo nivel (Graph Objects)
- **Amplio soporte de lenguajes**: Disponible en Python, R, JavaScript y otros lenguajes
- **Visualización 3D**: Soporte nativo para gráficos de dispersión 3D, gráficos de superficie y gráficos de malla

## Instalación

Plotly se puede instalar con pip o conda:

### Instalación con pip

```bash
# Basic installation
pip install plotly

# For use in Jupyter notebooks
pip install plotly nbformat

# For static image export (requires kaleido)
pip install kaleido
```

### Instalación con Conda

```bash
# Install from conda-forge
conda install -c plotly plotly

# For Jupyter Lab extension
conda install jupyterlab "ipywidgets>=7.5"
```

### Verificar la instalación

```python
import plotly
print(plotly.__version__)
```

## Plotly Express vs Graph Objects

Plotly ofrece dos interfaces principales para crear visualizaciones:

### Plotly Express (API de alto nivel)

**Plotly Express** es una interfaz de alto nivel diseñada para crear visualizaciones rápidamente con muy poco código. Es perfecta para el análisis exploratorio de datos y para crear con rapidez los tipos de gráficos más comunes.

```python
import plotly.express as px

# Built-in sample dataset (Iris)
df = px.data.iris()

# Simple scatter plot in one line
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species')
fig.show()
```

### Graph Objects (API de bajo nivel)

**Graph Objects** ofrece un control más detallado sobre cada aspecto de la visualización. Úsalo cuando necesites diseños personalizados, interacciones complejas o combinar varios tipos de gráficos.

```python
import plotly.graph_objects as go

# More control over chart elements
fig = go.Figure(data=go.Scatter(x=[1, 2, 3], y=[4, 5, 6]))
fig.update_layout(title='Custom Title', xaxis_title='X Axis')
fig.show()
```

**¿Cuándo usar cada una?**

- **Plotly Express**: Visualizaciones rápidas, tipos de gráficos estándar, análisis exploratorio
- **Graph Objects**: Diseños personalizados, gráficos complejos, máximo control

## Tipos de gráficos básicos

### Gráficos de líneas

Los gráficos de líneas son ideales para visualizar tendencias a lo largo del tiempo o datos continuos.

```python
import plotly.express as px
import pandas as pd

# Sample data
df = pd.DataFrame({
    'date': pd.date_range('2024-01-01', periods=100),
    'value': range(100),
    'category': ['A']*50 + ['B']*50
})

# Create line chart
fig = px.line(df, x='date', y='value', color='category',
              title='Time Series Data')
fig.show()
```

### Gráficos de dispersión

Los gráficos de dispersión ayudan a visualizar la relación entre dos variables.

```python
import plotly.express as px

# Using the iris dataset
df = px.data.iris()

fig = px.scatter(df, x='sepal_width', y='sepal_length',
                 color='species', size='petal_length',
                 hover_data=['petal_width'],
                 title='Iris Dataset Analysis')
fig.show()
```

![Ejemplo de gráfico de dispersión con Plotly](/plotly1.png)

### Gráficos de barras

Los gráficos de barras son excelentes para comparar datos categóricos.

```python
import plotly.express as px

# Sample data
data = {
    'product': ['Product A', 'Product B', 'Product C', 'Product D'],
    'sales': [120, 95, 150, 80]
}
df = pd.DataFrame(data)

# Vertical bar chart
fig = px.bar(df, x='product', y='sales',
             title='Product Sales Comparison',
             color='sales',
             color_continuous_scale='Viridis')
fig.show()

# Horizontal bar chart
fig = px.bar(df, x='sales', y='product', orientation='h',
             title='Product Sales (Horizontal)')
fig.show()
```

![Ejemplo de gráfico de barras con Plotly](/plotly3.png)

### Histogramas

Los histogramas muestran la distribución de datos numéricos.

```python
import plotly.express as px
import numpy as np

# Generate random data
data = np.random.randn(1000)

fig = px.histogram(data, nbins=30,
                   title='Distribution of Random Data',
                   labels={'value': 'Values', 'count': 'Frequency'})
fig.show()
```

### Diagramas de caja

Los diagramas de caja muestran la distribución de los datos basándose en cuartiles.

```python
import plotly.express as px

df = px.data.tips()

fig = px.box(df, x='day', y='total_bill', color='smoker',
             title='Restaurant Bills by Day and Smoking Status')
fig.show()
```

### Gráficos circulares

Los gráficos circulares muestran la composición de datos categóricos.

```python
import plotly.express as px

data = {
    'category': ['Category A', 'Category B', 'Category C', 'Category D'],
    'values': [30, 25, 20, 25]
}
df = pd.DataFrame(data)

fig = px.pie(df, values='values', names='category',
             title='Distribution by Category',
             hole=0.3)  # Creates a donut chart
fig.show()
```

## Personalización y estilo

### Actualizar el diseño

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Customize layout
fig.update_layout(
    title='Customized Iris Dataset',
    title_font_size=24,
    title_font_color='navy',
    xaxis_title='Sepal Width (cm)',
    yaxis_title='Sepal Length (cm)',
    plot_bgcolor='lightgray',
    width=800,
    height=600,
    showlegend=True,
    legend=dict(
        orientation="h",
        yanchor="bottom",
        y=1.02,
        xanchor="right",
        x=1
    )
)
fig.show()
```

### Colores personalizados

```python
import plotly.express as px

df = px.data.iris()

# Using custom color palette
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species',
                 color_discrete_map={
                     'setosa': '#FF6B6B',
                     'versicolor': '#4ECDC4',
                     'virginica': '#45B7D1'
                 })
fig.show()

# Using built-in color scales
fig = px.scatter(df, x='sepal_width', y='sepal_length',
                 color='petal_length',
                 color_continuous_scale='Viridis')
fig.show()
```

### Marcadores y líneas

```python
import plotly.graph_objects as go

fig = go.Figure()

fig.add_trace(go.Scatter(
    x=[1, 2, 3, 4],
    y=[10, 15, 13, 17],
    mode='markers+lines',
    marker=dict(
        size=12,
        color='red',
        symbol='diamond',
        line=dict(width=2, color='darkred')
    ),
    line=dict(
        color='blue',
        width=3,
        dash='dash'
    )
))

fig.update_layout(title='Custom Markers and Lines')
fig.show()
```

## Subgráficos y múltiples gráficos

Plotly facilita la creación de varios gráficos en una sola figura.

```python
from plotly.subplots import make_subplots
import plotly.graph_objects as go

# Create 2x2 subplot grid
fig = make_subplots(
    rows=2, cols=2,
    subplot_titles=('Plot 1', 'Plot 2', 'Plot 3', 'Plot 4'),
    specs=[[{'type': 'scatter'}, {'type': 'bar'}],
           [{'type': 'scatter'}, {'type': 'box'}]]
)

# Add traces to different subplots
fig.add_trace(
    go.Scatter(x=[1, 2, 3], y=[4, 5, 6]),
    row=1, col=1
)

fig.add_trace(
    go.Bar(x=['A', 'B', 'C'], y=[10, 20, 15]),
    row=1, col=2
)

fig.add_trace(
    go.Scatter(x=[1, 2, 3], y=[2, 5, 3], mode='lines'),
    row=2, col=1
)

fig.add_trace(
    go.Box(y=[1, 2, 3, 4, 5, 6, 7, 8, 9]),
    row=2, col=2
)

fig.update_layout(height=600, showlegend=False, title_text="Multiple Subplots")
fig.show()
```

## Visualizaciones 3D

Plotly destaca en la creación de visualizaciones 3D interactivas.

```python
import plotly.graph_objects as go
import numpy as np

# Generate 3D data
t = np.linspace(0, 10, 100)
x = np.sin(t)
y = np.cos(t)
z = t

# Create 3D scatter plot
fig = go.Figure(data=[go.Scatter3d(
    x=x, y=y, z=z,
    mode='markers',
    marker=dict(
        size=4,
        color=z,
        colorscale='Viridis',
        showscale=True
    )
)])

fig.update_layout(
    title='3D Scatter Plot',
    scene=dict(
        xaxis_title='X Axis',
        yaxis_title='Y Axis',
        zaxis_title='Z Axis'
    )
)
fig.show()
```

![Ejemplo de gráfico de dispersión 3D con Plotly](/plotly2.png)

## Exportar visualizaciones

### Guardar como HTML

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Save as interactive HTML file
fig.write_html('plot.html')
```

### Guardar como imagen estática

```python
# Requires kaleido: pip install kaleido

# Save as PNG
fig.write_image('plot.png', width=800, height=600)

# Save as PDF
fig.write_image('plot.pdf')

# Save as SVG
fig.write_image('plot.svg')
```

### Mostrar en un notebook de Jupyter

```python
# Default renderer
fig.show()

# Specify renderer
fig.show(renderer='notebook')
fig.show(renderer='browser')
```

## Funciones avanzadas

### Animaciones interactivas

```python
import plotly.express as px

df = px.data.gapminder()

fig = px.scatter(df, x='gdpPercap', y='lifeExp',
                 animation_frame='year',
                 animation_group='country',
                 size='pop', color='continent',
                 hover_name='country',
                 log_x=True,
                 size_max=60,
                 range_x=[100, 100000],
                 range_y=[25, 90])

fig.update_layout(title='Global Development Over Time')
fig.show()
```

### Agregar anotaciones

```python
import plotly.graph_objects as go

fig = go.Figure()

fig.add_trace(go.Scatter(
    x=[1, 2, 3, 4, 5],
    y=[1, 3, 2, 4, 3],
    mode='lines+markers'
))

# Add annotation
fig.add_annotation(
    x=3, y=2,
    text='Important Point',
    showarrow=True,
    arrowhead=2,
    arrowcolor='red',
    arrowsize=1,
    arrowwidth=2
)

fig.show()
```

### Menús desplegables

```python
import plotly.graph_objects as go

fig = go.Figure()

# Add traces
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 2, 3], name='Linear'))
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 4, 9], name='Quadratic'))

# Add dropdown menu
fig.update_layout(
    updatemenus=[
        dict(
            buttons=list([
                dict(label='Linear',
                     method='update',
                     args=[{'visible': [True, False]}]),
                dict(label='Quadratic',
                     method='update',
                     args=[{'visible': [False, True]}]),
                dict(label='Both',
                     method='update',
                     args=[{'visible': [True, True]}])
            ]),
            direction='down',
            showactive=True,
        )
    ]
)

fig.show()
```

## Mejores prácticas

### Optimización del rendimiento

1. **Usa WebGL para conjuntos de datos grandes**: Para gráficos de dispersión con >10,000 puntos

   ```python
   fig = go.Figure(data=go.Scattergl(x=x, y=y))  # Note: Scattergl instead of Scatter
   ```

2. **Reduce la cantidad de puntos**: Submuestrea cuando sea apropiado

   ```python
   df_sampled = df.sample(n=1000)  # Random sample
   ```

3. **Usa Plotly Express**: Generalmente es más rápido para gráficos estándar

### Accesibilidad

1. **Agrega títulos y etiquetas descriptivos**
2. **Usa paletas aptas para personas con daltonismo**
3. **Incluye texto alternativo al exportar**
4. **Asegura un contraste suficiente**

### Organización del código

```python
import plotly.express as px

def create_scatter_plot(df, x_col, y_col, color_col=None):
    """Create a standardized scatter plot"""
    fig = px.scatter(df, x=x_col, y=y_col, color=color_col)
    fig.update_layout(
        template='plotly_white',
        title_font_size=16,
        font=dict(family='Arial', size=12)
    )
    return fig

# Use the function
import pandas as pd

df = pd.DataFrame({
    'x_data': [1, 2, 3, 4, 5, 6],
    'y_data': [2, 4, 3, 6, 5, 7],
    'category': ['A', 'A', 'B', 'B', 'C', 'C'],
})
fig = create_scatter_plot(df, 'x_data', 'y_data', 'category')
fig.show()
```

## Casos de uso comunes

### Análisis de series temporales

```python
import plotly.express as px
import pandas as pd

# Stock price example
dates = pd.date_range('2024-01-01', periods=100)
prices = pd.Series(range(100)) + pd.Series(range(100)).apply(lambda x: x * 0.5)

df = pd.DataFrame({'date': dates, 'price': prices})

fig = px.line(df, x='date', y='price',
              title='Stock Price Over Time')
fig.update_xaxes(rangeslider_visible=True)
fig.show()
```

### Distribuciones estadísticas

```python
import plotly.express as px
import numpy as np
import pandas as pd

# Three groups of 200 samples with shifted means
data = [np.random.randn(200) + i for i in range(3)]
labels = ['Group A', 'Group B', 'Group C']
df_dist = pd.DataFrame({
    'value': np.concatenate(data),
    'group': np.repeat(labels, 200),
})

# Overlaid density histograms with a rug plot of the raw values
fig = px.histogram(
    df_dist, x='value', color='group',
    histnorm='probability density', barmode='overlay',
    opacity=0.6, marginal='rug',
)
fig.update_layout(title='Distribution Comparison')
fig.show()
```

`plotly.figure_factory.create_distplot`, que se usa en tutoriales más antiguos, se eliminó en Plotly 6, así que usa Plotly Express para los gráficos de distribución.

### Mapas de calor de correlación

```python
import plotly.express as px

df = px.data.iris()
correlation = df.select_dtypes(include=['float64']).corr()

fig = px.imshow(correlation,
                text_auto=True,
                color_continuous_scale='RdBu_r',
                title='Correlation Heatmap')
fig.show()
```

![Ejemplo de mapa de calor de correlación con Plotly](/plotly4.png)

## Conclusión

Plotly es una biblioteca increíblemente versátil que aporta interactividad y belleza a la visualización de datos en Python. Ya sea que crees gráficos sencillos con Plotly Express o construyas dashboards complejos con Graph Objects, Plotly te ofrece las herramientas que necesitas para comunicar datos de forma efectiva.

**Puntos clave:**

- **Empieza con Plotly Express** para prototipar rápidamente y crear tipos de gráficos comunes
- **Usa Graph Objects** cuando necesites un control detallado
- **Aprovecha la interactividad** para que la exploración de tus datos sea más intuitiva
- **Combínalo con otras herramientas** como Dash para crear aplicaciones web completas
- **Exporta con flexibilidad** a HTML para compartir o a imágenes estáticas para publicaciones

Gracias a su documentación completa, su comunidad activa y su desarrollo continuo, Plotly se ha convertido en una herramienta esencial para científicos de datos, analistas y desarrolladores que trabajan con visualización de datos en Python. La posibilidad de crear gráficos interactivos con calidad de publicación usando muy poco código lo convierte en una excelente opción tanto para principiantes como para profesionales con experiencia.
