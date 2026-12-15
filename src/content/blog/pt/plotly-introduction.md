---
author: Obed Macallums
pubDatetime: 2025-11-02T14:30:00Z
title: "Introdução ao Plotly: visualização de dados interativa em Python"
featured: false
draft: false
tags:
  - python
  - plotly
  - data-visualization
  - interactive
  - data-science
description: "Uma introdução completa ao Plotly para Python, abordando visualização de dados interativa, tipos de gráficos, opções de personalização e boas práticas. Aprenda a criar visualizações interativas incríveis com o Plotly Express e o Graph Objects."
translationOf: "plotly-introduction"
sourceHash: "53679bddf5d6e0650c37340ce9e32f9136aece761eea38fbaab448f0c3dbffb9"
translatedAt: "2026-12-15T01:51:35.768Z"
---

O **Plotly** é uma poderosa biblioteca de gráficos open source que cria gráficos interativos com qualidade de publicação. Diferente das bibliotecas de visualização estática, o Plotly gera gráficos interativos em que os usuários podem dar zoom, arrastar e passar o mouse para explorar os dados em detalhe. Neste guia, vamos explorar os fundamentos do Plotly e aprender a criar visualizações bonitas e interativas em Python.

## Índice

## O que é o Plotly?

O Plotly é uma biblioteca de visualização de dados que suporta mais de 40 tipos de gráficos diferentes, incluindo gráficos científicos, gráficos 3D, gráficos estatísticos, gráficos financeiros, mapas e muito mais. Ele é construído sobre a biblioteca JavaScript open source Plotly.js, o que torna todos os gráficos interativos por padrão.

### Principais recursos

- **Interatividade**: todos os gráficos são interativos, com zoom, arraste, tooltips ao passar o mouse e eventos de clique
- **Bonito por padrão**: gráficos com aparência profissional com o mínimo de configuração
- **Baseado na web**: os gráficos podem ser incorporados em aplicações web, notebooks Jupyter ou salvos como HTML
- **Múltiplas APIs**: oferece tanto uma interface de alto nível (Plotly Express) quanto uma de baixo nível (Graph Objects)
- **Amplo suporte a linguagens**: disponível em Python, R, JavaScript e outras linguagens
- **Visualização 3D**: suporte nativo a gráficos de dispersão 3D, gráficos de superfície e gráficos de malha

## Instalação

O Plotly pode ser instalado usando pip ou conda:

### Instalando via pip

```bash
# Instalação básica
pip install plotly

# Para usar em notebooks Jupyter
pip install plotly nbformat

# Para exportar imagens estáticas (requer kaleido)
pip install kaleido
```

### Instalando com Conda

```bash
# Instalar a partir do conda-forge
conda install -c plotly plotly

# Para a extensão do Jupyter Lab
conda install jupyterlab "ipywidgets>=7.5"
```

### Verificando a instalação

```python
import plotly
print(plotly.__version__)
```

## Plotly Express vs Graph Objects

O Plotly oferece duas interfaces principais para criar visualizações:

### Plotly Express (API de alto nível)

O **Plotly Express** é uma interface de alto nível pensada para criar visualizações rapidamente, com o mínimo de código. Ele é perfeito para análise exploratória de dados e para criar tipos de gráficos comuns de forma rápida.

```python
import plotly.express as px

# Conjunto de dados de exemplo embutido (Iris)
df = px.data.iris()

# Gráfico de dispersão simples em uma linha
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species')
fig.show()
```

### Graph Objects (API de baixo nível)

O **Graph Objects** oferece um controle mais granular sobre cada aspecto da visualização. Use-o quando precisar de layouts personalizados, interações complexas ou combinar vários tipos de gráficos.

```python
import plotly.graph_objects as go

# Mais controle sobre os elementos do gráfico
fig = go.Figure(data=go.Scatter(x=[1, 2, 3], y=[4, 5, 6]))
fig.update_layout(title='Custom Title', xaxis_title='X Axis')
fig.show()
```

**Quando usar cada um?**

- **Plotly Express**: visualizações rápidas, tipos de gráficos padrão, análise exploratória
- **Graph Objects**: layouts personalizados, gráficos complexos, controle máximo

## Tipos básicos de gráficos

### Gráficos de linha

Os gráficos de linha são ideais para visualizar tendências ao longo do tempo ou dados contínuos.

```python
import plotly.express as px
import pandas as pd

# Dados de exemplo
df = pd.DataFrame({
    'date': pd.date_range('2024-01-01', periods=100),
    'value': range(100),
    'category': ['A']*50 + ['B']*50
})

# Criar o gráfico de linha
fig = px.line(df, x='date', y='value', color='category',
              title='Time Series Data')
fig.show()
```

### Gráficos de dispersão

Os gráficos de dispersão ajudam a visualizar a relação entre duas variáveis.

```python
import plotly.express as px

# Usando o conjunto de dados iris
df = px.data.iris()

fig = px.scatter(df, x='sepal_width', y='sepal_length',
                 color='species', size='petal_length',
                 hover_data=['petal_width'],
                 title='Iris Dataset Analysis')
fig.show()
```

![Exemplo de gráfico de dispersão do Plotly](/plotly1.png)

### Gráficos de barras

Os gráficos de barras são excelentes para comparar dados categóricos.

```python
import plotly.express as px

# Dados de exemplo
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

![Exemplo de gráfico de barras do Plotly](/plotly3.png)

### Histogramas

Os histogramas mostram a distribuição de dados numéricos.

```python
import plotly.express as px
import numpy as np

# Gerar dados aleatórios
data = np.random.randn(1000)

fig = px.histogram(data, nbins=30,
                   title='Distribution of Random Data',
                   labels={'value': 'Values', 'count': 'Frequency'})
fig.show()
```

### Box plots

Os box plots exibem a distribuição dos dados com base em quartis.

```python
import plotly.express as px

df = px.data.tips()

fig = px.box(df, x='day', y='total_bill', color='smoker',
             title='Restaurant Bills by Day and Smoking Status')
fig.show()
```

### Gráficos de pizza

Os gráficos de pizza mostram a composição de dados categóricos.

```python
import plotly.express as px

data = {
    'category': ['Category A', 'Category B', 'Category C', 'Category D'],
    'values': [30, 25, 20, 25]
}
df = pd.DataFrame(data)

fig = px.pie(df, values='values', names='category',
             title='Distribution by Category',
             hole=0.3)  # Cria um gráfico de rosca
fig.show()
```

## Personalização e estilo

### Atualizando o layout

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Personalizar o layout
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

### Cores personalizadas

```python
import plotly.express as px

df = px.data.iris()

# Usando uma paleta de cores personalizada
fig = px.scatter(df, x='sepal_width', y='sepal_length', color='species',
                 color_discrete_map={
                     'setosa': '#FF6B6B',
                     'versicolor': '#4ECDC4',
                     'virginica': '#45B7D1'
                 })
fig.show()

# Usando escalas de cores embutidas
fig = px.scatter(df, x='sepal_width', y='sepal_length',
                 color='petal_length',
                 color_continuous_scale='Viridis')
fig.show()
```

### Marcadores e linhas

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

## Subplots e múltiplos gráficos

O Plotly facilita a criação de vários gráficos em uma única figura.

```python
from plotly.subplots import make_subplots
import plotly.graph_objects as go

# Criar uma grade de subplots 2x2
fig = make_subplots(
    rows=2, cols=2,
    subplot_titles=('Plot 1', 'Plot 2', 'Plot 3', 'Plot 4'),
    specs=[[{'type': 'scatter'}, {'type': 'bar'}],
           [{'type': 'scatter'}, {'type': 'box'}]]
)

# Adicionar traces a diferentes subplots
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

## Visualizações 3D

O Plotly se destaca na criação de visualizações 3D interativas.

```python
import plotly.graph_objects as go
import numpy as np

# Gerar dados 3D
t = np.linspace(0, 10, 100)
x = np.sin(t)
y = np.cos(t)
z = t

# Criar o gráfico de dispersão 3D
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

![Exemplo de gráfico de dispersão 3D do Plotly](/plotly2.png)

## Exportando visualizações

### Salvar como HTML

```python
import plotly.express as px

df = px.data.iris()
fig = px.scatter(df, x='sepal_width', y='sepal_length')

# Salvar como arquivo HTML interativo
fig.write_html('plot.html')
```

### Salvar como imagem estática

```python
# Requer kaleido: pip install kaleido

# Salvar como PNG
fig.write_image('plot.png', width=800, height=600)

# Salvar como PDF
fig.write_image('plot.pdf')

# Salvar como SVG
fig.write_image('plot.svg')
```

### Exibir no Jupyter Notebook

```python
# Renderizador padrão
fig.show()

# Especificar o renderizador
fig.show(renderer='notebook')
fig.show(renderer='browser')
```

## Recursos avançados

### Animações interativas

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

### Adicionando anotações

```python
import plotly.graph_objects as go

fig = go.Figure()

fig.add_trace(go.Scatter(
    x=[1, 2, 3, 4, 5],
    y=[1, 3, 2, 4, 3],
    mode='lines+markers'
))

# Adicionar uma anotação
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

### Menus suspensos

```python
import plotly.graph_objects as go

fig = go.Figure()

# Adicionar traces
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 2, 3], name='Linear'))
fig.add_trace(go.Scatter(x=[1, 2, 3], y=[1, 4, 9], name='Quadratic'))

# Adicionar um menu suspenso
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

## Boas práticas

### Otimização de desempenho

1. **Use WebGL para conjuntos de dados grandes**: para gráficos de dispersão com mais de 10.000 pontos

   ```python
   fig = go.Figure(data=go.Scattergl(x=x, y=y))  # Observação: Scattergl em vez de Scatter
   ```

2. **Reduza a quantidade de pontos**: faça downsampling quando fizer sentido

   ```python
   df_sampled = df.sample(n=1000)  # Amostra aleatória
   ```

3. **Use o Plotly Express**: geralmente é mais rápido para gráficos padrão

### Acessibilidade

1. **Adicione títulos e rótulos descritivos**
2. **Use paletas amigáveis para daltônicos**
3. **Inclua texto alternativo ao exportar**
4. **Garanta contraste suficiente**

### Organização do código

```python
import plotly.express as px

def create_scatter_plot(df, x_col, y_col, color_col=None):
    """Cria um gráfico de dispersão padronizado"""
    fig = px.scatter(df, x=x_col, y=y_col, color=color_col)
    fig.update_layout(
        template='plotly_white',
        title_font_size=16,
        font=dict(family='Arial', size=12)
    )
    return fig

# Usar a função
import pandas as pd

df = pd.DataFrame({
    'x_data': [1, 2, 3, 4, 5, 6],
    'y_data': [2, 4, 3, 6, 5, 7],
    'category': ['A', 'A', 'B', 'B', 'C', 'C'],
})
fig = create_scatter_plot(df, 'x_data', 'y_data', 'category')
fig.show()
```

## Casos de uso comuns

### Análise de séries temporais

```python
import plotly.express as px
import pandas as pd

# Exemplo de preço de ações
dates = pd.date_range('2024-01-01', periods=100)
prices = pd.Series(range(100)) + pd.Series(range(100)).apply(lambda x: x * 0.5)

df = pd.DataFrame({'date': dates, 'price': prices})

fig = px.line(df, x='date', y='price',
              title='Stock Price Over Time')
fig.update_xaxes(rangeslider_visible=True)
fig.show()
```

### Distribuições estatísticas

```python
import plotly.express as px
import numpy as np
import pandas as pd

# Três grupos de 200 amostras com médias deslocadas
data = [np.random.randn(200) + i for i in range(3)]
labels = ['Group A', 'Group B', 'Group C']
df_dist = pd.DataFrame({
    'value': np.concatenate(data),
    'group': np.repeat(labels, 200),
})

# Histogramas de densidade sobrepostos com um rug plot dos valores brutos
fig = px.histogram(
    df_dist, x='value', color='group',
    histnorm='probability density', barmode='overlay',
    opacity=0.6, marginal='rug',
)
fig.update_layout(title='Distribution Comparison')
fig.show()
```

O `plotly.figure_factory.create_distplot`, usado em tutoriais mais antigos, foi removido no Plotly 6; por isso, use o Plotly Express para gráficos de distribuição.

### Mapas de calor de correlação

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

![Exemplo de mapa de calor de correlação do Plotly](/plotly4.png)

## Conclusão

O Plotly é uma biblioteca incrivelmente versátil que traz interatividade e beleza à visualização de dados em Python. Seja criando gráficos simples com o Plotly Express ou montando dashboards complexos com o Graph Objects, o Plotly oferece as ferramentas de que você precisa para comunicar dados de forma eficaz.

**Principais lições:**

- **Comece com o Plotly Express** para prototipagem rápida e tipos de gráficos comuns
- **Use o Graph Objects** quando precisar de controle refinado
- **Aproveite a interatividade** para tornar a exploração dos seus dados mais intuitiva
- **Combine com outras ferramentas**, como o Dash, para aplicações web completas
- **Exporte com flexibilidade** para HTML, para compartilhar, ou para imagens estáticas, para publicações

Com sua documentação abrangente, comunidade ativa e desenvolvimento contínuo, o Plotly se tornou uma ferramenta essencial para cientistas de dados, analistas e desenvolvedores que trabalham com visualização de dados em Python. A capacidade de criar gráficos interativos com qualidade de publicação usando pouquíssimo código faz dele uma excelente escolha tanto para iniciantes quanto para profissionais experientes.
