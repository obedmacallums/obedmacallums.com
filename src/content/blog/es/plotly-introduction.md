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
description: "Una introducción completa a Plotly para Python que cubre la visualización interactiva de datos, los tipos de gráficos, las opciones de personalización y las buenas prácticas. Aprende a crear visualizaciones interactivas impresionantes con Plotly Express y Graph Objects."
translationOf: "plotly-introduction"
sourceHash: "53679bddf5d6e0650c37340ce9e32f9136aece761eea38fbaab448f0c3dbffb9"
translatedAt: "2026-12-15T01:51:35.768Z"
---

**Plotly** es una potente biblioteca de gráficos de código abierto que permite crear en línea gráficos interactivos con calidad de publicación. A diferencia de las bibliotecas de visualización estáticas, Plotly genera gráficos interactivos en los que los usuarios pueden hacer zoom, desplazarse y pasar el cursor para explorar los datos en detalle. En esta guía exploraremos los fundamentos de Plotly y aprenderemos a crear visualizaciones interactivas y atractivas en Python.

## Tabla de contenidos

## ¿Qué es Plotly?

Plotly es una biblioteca de visualización de datos que admite más de 40 tipos de gráficos distintos, entre ellos gráficos científicos, gráficos 3D, gráficos estadísticos, gráficos financieros, mapas y más. Está construida sobre la biblioteca de JavaScript de código abierto Plotly.js, por lo que todos los gráficos son interactivos de forma predeterminada.

### Características principales

- **Interactividad**: todos los gráficos son interactivos, con zoom, desplazamiento, tooltips al pasar el cursor y eventos de clic
- **Atractivos desde el inicio**: gráficos de aspecto profesional con una configuración mínima
- **Basados en la web**: los gráficos se pueden incrustar en aplicaciones web y notebooks de Jupyter, o guardarse como HTML
- **Varias APIs**: ofrece una interfaz de alto nivel (Plotly Express) y otra de bajo nivel (Graph Objects)
- **Amplio soporte de lenguajes**: disponible en Python, R, JavaScript y otros lenguajes
- **Visualización 3D**: soporte nativo para diagramas de dispersión 3D, gráficos de superficie y gráficos de malla

## Instalación

Plotly se puede instalar con pip o conda:

### Instalación con pip

```bash
# Instalación básica
pip install plotly

# Para usar en notebooks de Jupyter
pip install plotly nbformat

# Para exportar imágenes estáticas (requiere kaleido)
pip install kaleido
```

### Instalación con Conda

```bash
# Instalar desde conda-forge
conda install -c plotly plotly

# Para la extensión de Jupyter Lab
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

**Plotly Express** es una interfaz de alto nivel diseñada para crear visualizaciones rápidamente con muy poco código. Es perfecta para el análisis exploratorio de datos y para crear rápidamente los tipos de gráficos más comunes.

```python
import plotly.express as px

# Conjunto de datos de ejemplo incluido (Iris)
df = px.data.iris()

# Diagrama de dispersión simple en una sola línea
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species')
fig.show()
```

### Graph Objects (API de bajo nivel)

**Graph Objects** ofrece un control más detallado sobre cada aspecto de la visualización. Úsalo cuando necesites diseños personalizados, interacciones complejas o combinar varios tipos de gráficos.

```python
import plotly.graph_objects as go

# Más control sobre los elementos del gráfico
fig = go.Figure(data=go.Scatter(x=[1, 2, 3], y=[4, 5, 6]))
fig.update_layout(title='Custom Title', xaxis_title='X Axis')
fig.show()
```

**¿Cuándo usar cada una?**

- **Plotly Express**: visualizaciones rápidas, tipos de gráficos estándar, análisis exploratorio
- **Graph Objects**: diseños personalizados, gráficos complejos, máximo control

## Tipos de gráficos básicos

### Gráficos de líneas

Los gráficos de líneas son ideales para visualizar tendencias a lo largo del tiempo o datos continuos.

```python
import plotly.express as px
import pandas as pd

# Datos de ejemplo
df = pd.DataFrame({
    'date': pd.date_range('2024-01-01', periods=100),
    'value': range(100),
    'category': ['A']*50 + ['B']*50
})

# Crear gráfico de líneas
fig = px.line(df, x='date', y='value', color='category',
              title='Time Series Data')
fig.show()
```

### Diagramas de dispersión

Los diagramas de dispersión ayudan a visualizar la relación entre dos variables.

```python
import plotly.express as px

# Usando el conjunto de datos iris
df = px.data.iris()

fig = px.scatter(df, x='sepal_width', y='sepal_length',
                 color='species', size='petal_length',
                 hover_data=['petal_width'],
                 title='Iris Dataset Analysis')
fig.show()
```

![Ejemplo de diagrama de dispersión en Plotly](/plotly1.png)

### Gráficos de barras

Los gráficos de barras son excelentes para comparar datos categóricos.

```python
import plotly.express as px

# Datos de ejemplo
data = {
    'product': ['Product A', 'Product B', 'Product C', 'Product D'],
    'sales': [120, 95, 150, 80]
}
df = pd.DataFrame(data)

# Gráfico de barras vertical
fig = px.bar(df, x='product', y='sales',
             title='Product Sales Comparison',
             color='sales',
             color_continuous_scale='Viridis')
fig.show()

# Gráfico de barras horizontal
fig = px.bar(df, x='sales', y='product', orientation='h',
             title='Product Sales (Horizontal)')
fig.show()
```

![Ejemplo de gráfico de barras en Plotly](/plotly3.png)

### Histogramas

Los histogramas muestran la distribución de datos numéricos.

```python
import plotly.express as px
import numpy as np

# Generar datos aleatorios
data = np.random.randn(1000)

fig = px.histogram(data, nbins=30,
                   title='Distribution of Random Data',
                   labels={'value': 'Values', 'count': 'Frequency'})
fig.show()
```

### Diagramas de caja

Los diagramas de caja muestran la distribución de los datos a partir de sus cuartiles.

```python
import plotly.express as px

df = px.data.tips()

fig = px.box(df, x='day', y='total_bill', color='smoker',
             title='Restaurant Bills by Day and Smoking Status')
fig.show()
```

### Gráficos de pastel

Los gráficos de pastel muestran la composición de datos categóricos.

```python
import plotly.express as px

data = {
    'category': ['Category A', 'Category B', 'Category C', 'Category D'],
    'values': [30, 25, 20, 25]
}
df = pd.DataFrame(data)

fig = px.pie(df, values='values', names='category',
             title='Distribution by Category',
             hole=0.3)  # Crea un gráfico de dona
fig.show()
```

## Personalización y estilos

### Actualizar el diseño

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Personalizar el diseño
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

# Usar una paleta de colores personalizada
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species',
                 color_discrete_map={
                     'setosa': '#FF6B6B',
                     'versicolor': '#4ECDC4',
                     'virginica': '#45B7D1'
                 })
fig.show()

# Usar escalas de color incluidas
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

# Crear una cuadrícula de subgráficos de 2x2
fig = make_subplots(
    rows=2, cols=2,
    subplot_titles=('Plot 1', 'Plot 2', 'Plot 3', 'Plot 4'),
    specs=[[{'type': 'scatter'}, {'type': 'bar'}],
           [{'type': 'scatter'}, {'type': 'box'}]]
)

# Agregar trazas a distintos subgráficos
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

# Generar datos 3D
t = np.linspace(0, 10, 100)
x = np.sin(t)
y = np.cos(t)
z = t

# Crear diagrama de dispersión 3D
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

![Ejemplo de diagrama de dispersión 3D en Plotly](/plotly2.png)

## Exportar visualizaciones

### Guardar como HTML

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Guardar como archivo HTML interactivo
fig.write_html('plot.html')
```

### Guardar como imagen estática

```python
# Requiere kaleido: pip install kaleido

# Guardar como PNG
fig.write_image('plot.png', width=800, height=600)

# Guardar como PDF
fig.write_image('plot.pdf')

# Guardar como SVG
fig.write_image('plot.svg')
```

### Mostrar en un notebook de Jupyter

```python
# Renderizador predeterminado
fig.show()

# Especificar el renderizador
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

# Agregar una anotación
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

# Agregar trazas
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 2, 3], name='Linear'))
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 4, 9], name='Quadratic'))

# Agregar menú desplegable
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

## Buenas prácticas

### Optimización del rendimiento

1. **Usa WebGL para conjuntos de datos grandes**: para diagramas de dispersión con >10,000 puntos

   ```python
   fig = go.Figure(data=go.Scattergl(x=x, y=y))  # Nota: Scattergl en lugar de Scatter
   ```

2. **Reduce la cantidad de puntos**: submuestrea cuando sea apropiado

   ```python
   df_sampled = df.sample(n=1000)  # Muestra aleatoria
   ```

3. **Usa Plotly Express**: en general es más rápido para gráficos estándar

### Accesibilidad

1. **Agrega títulos y etiquetas descriptivos**
2. **Usa paletas aptas para personas con daltonismo**
3. **Incluye texto alternativo al exportar**
4. **Asegura un contraste suficiente**

### Organización del código

```python
import plotly.express as px

def create_scatter_plot(df, x_col, y_col, color_col=None):
    """Crea un diagrama de dispersión estandarizado"""
    fig = px.scatter(df, x=x_col, y=y_col, color=color_col)
    fig.update_layout(
        template='plotly_white',
        title_font_size=16,
        font=dict(family='Arial', size=12)
    )
    return fig

# Usar la función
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

### Análisis de series de tiempo

```python
import plotly.express as px
import pandas as pd

# Ejemplo de precio de acciones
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

# Tres grupos de 200 muestras con medias desplazadas
data = [np.random.randn(200) + i for i in range(3)]
labels = ['Group A', 'Group B', 'Group C']
df_dist = pd.DataFrame({
    'value': np.concatenate(data),
    'group': np.repeat(labels, 200),
})

# Histogramas de densidad superpuestos con un rug plot de los valores originales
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

![Ejemplo de mapa de calor de correlación en Plotly](/plotly4.png)

## Conclusión

Plotly es una biblioteca increíblemente versátil que aporta interactividad y belleza a la visualización de datos en Python. Ya sea que crees gráficos simples con Plotly Express o construyas dashboards complejos con Graph Objects, Plotly te ofrece las herramientas que necesitas para comunicar datos de forma efectiva.

**Puntos clave:**

- **Comienza con Plotly Express** para prototipar rápidamente y crear los tipos de gráficos más comunes
- **Usa Graph Objects** cuando necesites un control detallado
- **Aprovecha la interactividad** para que la exploración de tus datos sea más intuitiva
- **Combínalo con otras herramientas** como Dash para crear aplicaciones web completas
- **Exporta con flexibilidad** a HTML para compartir o a imágenes estáticas para publicaciones

Con su documentación completa, su comunidad activa y su desarrollo continuo, Plotly se ha convertido en una herramienta esencial para científicos de datos, analistas y desarrolladores que trabajan con visualización de datos en Python. La posibilidad de crear gráficos interactivos con calidad de publicación usando muy poco código la convierte en una excelente opción tanto para principiantes como para profesionales con experiencia.
