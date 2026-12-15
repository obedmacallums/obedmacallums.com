---
author: Obed Macallums
pubDatetime: 2025-01-14T15:22:00Z
modDatetime: 2025-01-14T15:22:00Z
title: "Introdução ao Pandas"
featured: false
draft: false
tags:
  - python
  - pandas
description: "Uma introdução fácil de acompanhar à biblioteca Pandas para manipulação de dados em Python."
translationOf: "introduction-to-pandas"
sourceHash: "a7df8e1b57ffa82bf858a1ab0c36a996b9bb60d10943d09f94eb46a05b98c5fa"
translatedAt: "2026-12-15T06:45:59.426Z"
---

O Pandas é uma das bibliotecas mais populares e poderosas do Python para manipulação, análise e limpeza de dados. Este tutorial traz uma introdução fácil de acompanhar à biblioteca Pandas, cobrindo tudo, da instalação ao uso básico. Ao final deste post, você terá uma boa compreensão de como trabalhar com o Pandas no seu próximo projeto de dados.

## Índice

## O que é o Pandas?

O Pandas é uma biblioteca Python de código aberto que oferece estruturas de dados de alto desempenho e fáceis de usar, além de ferramentas de análise de dados. Ele é construído sobre o NumPy e é muito usado em ciência de dados, machine learning e tarefas de análise estatística.

Alguns dos principais recursos do Pandas são:

- Objeto **DataFrame** para lidar com dados tabulares com eixos rotulados
- Tratamento integrado de dados ausentes e limpeza
- Recursos intuitivos de alinhamento e reestruturação de dados
- Funcionalidade poderosa de group-by para resumir e agregar
- Manipulações de dados específicas para séries temporais

## Instalando o Pandas

Se você ainda não instalou o Pandas, pode fazer isso com um comando simples:

```bash
pip install pandas
```

Se você usa o [Anaconda](https://www.anaconda.com/), o Pandas geralmente já vem incluído por padrão. Para atualizá-lo, você pode executar:

```bash
conda install pandas
```

## Principais estruturas de dados do Pandas

O Pandas oferece principalmente duas estruturas de dados para manipulação de dados:

1. **Series**: um array unidimensional rotulado, capaz de armazenar qualquer tipo de dado.
2. **DataFrame**: uma estrutura de dados bidimensional rotulada, com colunas que podem ter tipos de dados diferentes (o objeto do Pandas mais usado).

Exemplo de criação de uma Series e de um DataFrame simples:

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

## Operações básicas

Depois de ter um DataFrame, você pode realizar várias operações sobre ele:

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

O Pandas também suporta operações vetorizadas, ou seja, você pode aplicar operações aritméticas ou lógicas em colunas inteiras sem escrever loops:

```python
df["Age_plus_ten"] = df["Age"] + 10
print(df)
```

## Lendo e gravando dados

O Pandas facilita a leitura e a gravação em diversos formatos de arquivo. Ao trabalhar com grandes conjuntos de dados, você pode otimizar o desempenho processando os dados em blocos (chunks) ou usando técnicas que economizam memória:

- **Usando chunksize**: ao ler arquivos grandes, use o parâmetro `chunksize` para carregar os dados em partes gerenciáveis.

```python
chunk_iter = pd.read_csv("large_data.csv", chunksize=1000)
for chunk in chunk_iter:
    # Process each chunk
    print(chunk.head())
```

- **Otimizando tipos de dados**: converta colunas para tipos de dados adequados para economizar memória. Por exemplo, converta inteiros para `int32` ou `int8` sempre que possível:

```python
df["column"] = df["column"].astype("int32")
```

O Pandas facilita a leitura e a gravação em diversos formatos de arquivo:

### Lendo arquivos CSV

```python
import pandas as pd

df_csv = pd.read_csv("data.csv")  # Reads a local CSV file
print(df_csv.head())
```

### Lendo arquivos Excel

```python
df_excel = pd.read_excel("data.xlsx", sheet_name="Sheet1")
print(df_excel.head())
```

### Gravando em CSV

```python
df.to_csv("output.csv", index=False)
```

### Gravando em Excel

```python
df.to_excel("output.xlsx", index=False, sheet_name="MyData")
```

## Limpeza e manipulação de dados

O Pandas oferece uma grande variedade de métodos para limpar e manipular seus dados:

- **Tratamento de dados ausentes**: `df.dropna()`, `df.fillna()`
- **Filtragem**: `df[df["Age"] > 25]`
- **Agrupamento**: `df.groupby("City").mean()`
- **Junção (merge)**: `pd.merge(df1, df2, on="id")`
- **Concatenação**: `pd.concat([df1, df2])`
- **Tabelas dinâmicas**: `df.pivot_table(values="Age", index="City")`

Exemplo de remoção de linhas com dados ausentes:

```python
df_clean = df.dropna()
```

Exemplo de preenchimento de valores ausentes com um valor padrão:

```python
df_filled = df.fillna(0)
```

```python
df_filled = df.fillna(0)
```

## Filtrando dados

O Pandas permite filtrar dados de várias formas. Veja alguns exemplos:

### Filtrando linhas com base nos valores de uma coluna

```python
# Filter rows where Age is greater than 30
filtered_df = df[df["Age"] > 30]
print(filtered_df)
```

### Filtrando com múltiplas condições

```python
# Filter rows where Age is greater than 25 and City is 'New York'
filtered_df = df[(df["Age"] > 25) & (df["City"] == "New York")]
print(filtered_df)
```

### Usando o método `isin`

```python
# Filter rows where City is either 'New York' or 'Paris'
filtered_df = df[df["City"].isin(["New York", "Paris"])]
print(filtered_df)
```

### Filtrando com o método `query`

```python
# Using query to filter rows
filtered_df = df.query("Age > 25 and City == 'London'")
print(filtered_df)
```

## Conclusão

O Pandas é uma biblioteca poderosa e versátil que simplifica muito a manipulação, a análise e a limpeza de dados em Python. Entender os fundamentos de Series, DataFrame e operações comuns como leitura, gravação e limpeza de dados vai colocar você no caminho de uma análise de dados bem-sucedida. Com o Pandas, você consegue lidar desde tarefas simples até transformações complexas de forma eficiente e pythônica.

Como próximos passos, vale explorar a [documentação do Pandas](https://pandas.pydata.org/docs/) para aprofundar seus conhecimentos. Você também pode colocar em prática o que aprendeu trabalhando em projetos reais, como analisar conjuntos de dados do [Kaggle](https://www.kaggle.com/) ou criar visualizações personalizadas usando Pandas e Matplotlib.
