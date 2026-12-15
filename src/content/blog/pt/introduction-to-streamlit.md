---
author: Obed Macallums
pubDatetime: 2025-06-15T16:30:00Z
modDatetime: 2025-06-15T16:30:00Z
title: "Introdução ao Streamlit"
featured: true
draft: false
tags:
  - python
  - streamlit
  - web-development
  - data-science
description: "Uma introdução fácil de acompanhar ao Streamlit para criar aplicações web interativas em Python."
translationOf: "introduction-to-streamlit"
sourceHash: "3de1512587fd693a0c58b8d549d317aaf44334758b756883ca6534574671e21d"
translatedAt: "2026-12-15T06:45:59.426Z"
---

O Streamlit é uma biblioteca Python revolucionária que transforma a maneira como cientistas de dados e desenvolvedores criam aplicações web. Este tutorial traz uma introdução fácil de acompanhar ao Streamlit, cobrindo tudo, da instalação à criação do seu primeiro app interativo. Ao final deste post, você terá uma boa compreensão de como usar o Streamlit para transformar seus scripts Python em aplicações web bonitas e fáceis de compartilhar.

## Índice

## O que é o Streamlit?

O Streamlit é um framework Python de código aberto que torna incrivelmente fácil criar e compartilhar aplicações web bonitas e personalizadas para projetos de machine learning e ciência de dados. Ele permite construir apps web interativos com apenas algumas linhas de código Python, sem exigir nenhum conhecimento de HTML, CSS ou JavaScript.

Alguns dos principais recursos do Streamlit incluem:

- **API simples** para criar widgets e layouts interativos
- **Atualizações em tempo real** enquanto você edita seu script Python
- **Suporte nativo** a bibliotecas populares de ciência de dados, como Pandas, Matplotlib e Plotly
- **Deploy fácil** para compartilhar seus apps com outras pessoas
- **Mecanismos de cache** para melhorar o desempenho com grandes conjuntos de dados

## Instalando o Streamlit

Instalar o Streamlit é simples com o pip:

```bash
pip install streamlit
```

Para verificar a instalação e ver um app de demonstração, execute:

```bash
streamlit hello
```

Isso abrirá uma janela do navegador com o aplicativo de demonstração do Streamlit, mostrando vários recursos e funcionalidades.

## Seu primeiro app com Streamlit

Vamos criar um app Streamlit simples do tipo "Hello World". Crie um novo arquivo Python chamado `app.py`:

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

Para rodar o app, salve o arquivo e execute:

```bash
streamlit run app.py
```

Seu navegador abrirá automaticamente para exibir sua aplicação web interativa!

## Componentes principais do Streamlit

O Streamlit oferece uma variedade de componentes para construir aplicações interativas:

### Exibição de texto e dados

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

### Upload de arquivos

```python
uploaded_file = st.file_uploader("Choose a CSV file", type="csv")
if uploaded_file is not None:
    df = pd.read_csv(uploaded_file)
    st.write(df)
```

## Construindo aplicações de dados interativas

O Streamlit brilha na construção de aplicações orientadas a dados. Aqui está um exemplo de um app simples de exploração de dados:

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

## Layout e estilo

O Streamlit oferece várias opções para organizar o layout do seu app:

### Colunas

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

### Containers e abas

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

## Cache para melhor desempenho

Ao trabalhar com grandes conjuntos de dados ou computações pesadas, o cache do Streamlit pode melhorar bastante o desempenho:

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

## Opções de deploy

O Streamlit oferece várias formas de fazer o deploy das suas aplicações:

### Streamlit Community Cloud

1. Envie seu código para um repositório no GitHub
2. Acesse [share.streamlit.io](https://share.streamlit.io)
3. Conecte sua conta do GitHub e selecione seu repositório
4. Seu app será publicado automaticamente!

### Deploy local

Para compartilhar localmente, basta executar:

```bash
streamlit run app.py --server.port 8080
```

### Deploy com Docker

Crie um `Dockerfile`:

```dockerfile
FROM python:3.9-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

EXPOSE 8501

CMD ["streamlit", "run", "app.py"]
```

## Boas práticas

Aqui estão algumas boas práticas para construir aplicações com Streamlit:

- **Use cache** para operações pesadas e carregamento de dados
- **Organize seu código** em funções e módulos para facilitar a manutenção
- **Adicione tratamento de erros** para deixar seu app mais robusto
- **Use o session state** para manter o estado entre as reexecuções quando necessário
- **Teste seu app** com diferentes entradas e casos extremos
- **Adicione documentação** e textos de ajuda para orientar os usuários

```python
# Example of session state usage
if 'counter' not in st.session_state:
    st.session_state.counter = 0

if st.button('Increment'):
    st.session_state.counter += 1

st.write(f'Counter: {st.session_state.counter}')
```

## Conclusão

O Streamlit é uma ferramenta que muda o jogo e democratiza o desenvolvimento de aplicações web para cientistas de dados e desenvolvedores Python. Com sua API intuitiva e recursos poderosos, você pode transformar rapidamente seus scripts de análise de dados em aplicações web interativas e fáceis de compartilhar. Entender os fundamentos de widgets, layouts, cache e deploy permitirá que você construa aplicações de dados sofisticadas com o mínimo de esforço.

Como próximos passos, considere explorar a [documentação do Streamlit](https://docs.streamlit.io/) para descobrir recursos avançados, como componentes personalizados e apps com várias páginas. Você também pode tentar construir aplicações do mundo real, como dashboards de métricas de negócio, demonstrações de modelos de machine learning ou ferramentas de exploração de dados para o seu domínio específico.
