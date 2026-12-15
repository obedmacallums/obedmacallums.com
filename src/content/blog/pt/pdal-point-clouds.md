---
author: Obed Macallums
pubDatetime: 2026-06-01T10:00:00Z
title: "Processando nuvens de pontos com PDAL"
featured: false
draft: false
tags:
  - pdal
  - python
  - point-cloud
  - lidar
  - geospatial
  - las
description: "Uma introdução prática ao PDAL (Point Data Abstraction Library) para processar nuvens de pontos LiDAR. Aprenda o modelo de pipeline, execute filtros pela linha de comando e em JSON, e integre o PDAL com Python e NumPy."
translationOf: "pdal-point-clouds"
sourceHash: "e1f78d50f2a24ea8540678bc94e2a0439ecfa1c617e5b9c97abb7d81d483c55d"
translatedAt: "2026-12-15T12:59:33.696Z"
---

**PDAL** (Point Data Abstraction Library) é uma biblioteca de código aberto para traduzir e processar dados de nuvens de pontos. Se você já trabalha com formatos como **.LAS** e **.LAZ**, o PDAL é o próximo passo natural quando você precisa criar fluxos de processamento repetíveis: reprojetar coordenadas, remover outliers, classificar o solo ou converter entre dezenas de formatos. Neste artigo, exploramos o modelo de pipeline do PDAL, suas ferramentas de linha de comando e como usá-lo a partir do Python.

## Índice

## O que é o PDAL?

O PDAL é uma biblioteca em C++ (com interface de linha de comando e bindings para Python) projetada em torno de uma ideia simples, mas poderosa: o processamento de nuvens de pontos como um **pipeline** de estágios. Ele suporta leitura e escrita de mais de 30 formatos — incluindo LAS, LAZ, PLY, E57, COPC e texto — e oferece um amplo catálogo de filtros para operações geométricas e estatísticas.

Ele costuma ser comparado com outras duas ferramentas que você talvez já conheça:

- **laspy**: excelente para leitura e escrita de baixo nível de arquivos LAS/LAZ em Python, mas não é um framework de processamento.
- **Open3D**: focado em geometria 3D, registro e visualização.

O PDAL ocupa um lugar diferente: ele é especializado em **tradução de formatos** e **fluxos de processamento em lote**, o que faz dele o GDAL do mundo das nuvens de pontos.

## Instalação

A forma recomendada de instalar o PDAL junto com seus bindings para Python é pelo Conda, que cuida das dependências nativas para você:

```bash
# Install PDAL and the Python bindings via conda-forge
conda install -c conda-forge pdal python-pdal
```

Os bindings para Python também estão disponíveis no PyPI, mas observe que eles exigem uma instalação do PDAL já existente no seu sistema:

```bash
# Requires the PDAL native library to be installed first
pip install pdal
```

Você pode verificar a instalação e conferir os estágios disponíveis com:

```bash
pdal --version
pdal --drivers   # List available readers, filters, and writers
```

## Conceito central: o pipeline

Tudo no PDAL gira em torno do **pipeline**, uma sequência ordenada de estágios pela qual os pontos fluem:

```text
readers  →  filters  →  writers
```

- **Readers** carregam pontos de uma origem (por exemplo, `readers.las`).
- **Filters** transformam, classificam ou removem pontos (por exemplo, `filters.reprojection`).
- **Writers** salvam os pontos processados em um destino (por exemplo, `writers.las`).

Um pipeline é descrito de forma declarativa em **JSON**. Isso torna os fluxos de trabalho reproduzíveis, fáceis de versionar e de compartilhar.

## Usando a CLI

Antes de escrever pipelines completos, a interface de linha de comando permite inspecionar e converter arquivos rapidamente.

Inspecione os metadados e o cabeçalho de um arquivo:

```bash
pdal info input.laz
```

Obtenha estatísticas resumidas de cada dimensão:

```bash
pdal info --stats input.laz
```

Converta entre formatos — o comando `translate` monta um pipeline simples para você:

```bash
# Convert LAZ to LAS
pdal translate input.laz output.las
```

Execute um pipeline completo definido em um arquivo JSON:

```bash
pdal pipeline pipeline.json
```

## Pipelines em JSON

Um pipeline pode ser tão simples quanto uma lista de strings de estágios. O pipeline a seguir lê um arquivo LAS e o grava novamente como LAZ compactado:

```json
{
  "pipeline": [
    "input.las",
    {
      "type": "writers.las",
      "filename": "output.laz",
      "compression": "laszip"
    }
  ]
}
```

Quando você precisa de mais controle, cada estágio vira um objeto com um `type` e suas opções. Aqui está um pipeline que lê um arquivo, aplica um filtro e grava o resultado:

```json
{
  "pipeline": [
    {
      "type": "readers.las",
      "filename": "input.laz"
    },
    {
      "type": "filters.range",
      "limits": "Classification[2:2]"
    },
    {
      "type": "writers.las",
      "filename": "ground_only.laz",
      "compression": "laszip"
    }
  ]
}
```

Neste exemplo, `filters.range` mantém apenas os pontos cujo valor de `Classification` é igual a `2` (o código ASPRS para solo), gerando um arquivo que contém só os pontos de solo.

## Filtros comuns

O PDAL vem com um conjunto rico de filtros. Estes são alguns dos mais úteis no trabalho diário com nuvens de pontos.

### Reprojeção

Transforme coordenadas de um sistema de referência espacial para outro:

```json
{
  "type": "filters.reprojection",
  "in_srs": "EPSG:4326",
  "out_srs": "EPSG:32633"
}
```

### Recorte

Mantenha apenas os pontos dentro de uma caixa delimitadora ou de um polígono:

```json
{
  "type": "filters.crop",
  "bounds": "([500000, 500500], [4500000, 4500500])"
}
```

### Subamostragem

Reduza a densidade de pontos mantendo um ponto representativo por voxel — útil para acelerar o processamento posterior:

```json
{
  "type": "filters.voxelcenternearestneighbor",
  "cell": 1.0
}
```

### Remoção de outliers

Detecte e marque outliers estatísticos e, em seguida, descarte-os:

```json
[
  {
    "type": "filters.outlier",
    "method": "statistical",
    "mean_k": 8,
    "multiplier": 2.0
  },
  {
    "type": "filters.range",
    "limits": "Classification![7:7]"
  }
]
```

O estágio `filters.outlier` marca os pontos de ruído com a classificação `7`; o `filters.range` seguinte os remove.

### Classificação do solo

Classifique os pontos de solo usando o Simple Morphological Filter (SMRF):

```json
{
  "type": "filters.smrf"
}
```

## Usando o PDAL a partir do Python

Os bindings para Python permitem executar pipelines de forma programática e acessar os resultados como **arrays estruturados do NumPy**, o que torna o PDAL um complemento natural do ecossistema científico do Python.

```python
import pdal
import json

# Define the pipeline as a Python dict
pipeline_def = {
    "pipeline": [
        {
            "type": "readers.las",
            "filename": "input.laz"
        },
        {
            "type": "filters.outlier",
            "method": "statistical",
            "mean_k": 8,
            "multiplier": 2.0
        }
    ]
}

# Create and execute the pipeline
pipeline = pdal.Pipeline(json.dumps(pipeline_def))
count = pipeline.execute()
print(f"Processed {count} points")

# Access the results as NumPy arrays
arrays = pipeline.arrays
points = arrays[0]

print(f"Available dimensions: {points.dtype.names}")
print(f"First point X, Y, Z: {points['X'][0]}, {points['Y'][0]}, {points['Z'][0]}")
```

Como `points` é um array estruturado do NumPy, você pode calcular estatísticas, filtrar dimensões ou passar os dados diretamente para outras bibliotecas:

```python
import numpy as np

# Compute the elevation range
z = points["Z"]
print(f"Min Z: {z.min():.2f}, Max Z: {z.max():.2f}, Mean Z: {z.mean():.2f}")
```

## Exemplo prático

Vamos combinar vários estágios em um fluxo de trabalho realista de ponta a ponta. O pipeline a seguir lê um arquivo LAZ, reprojeta-o para uma zona UTM, remove outliers estatísticos, classifica o solo e grava o resultado limpo novamente em LAZ:

```json
{
  "pipeline": [
    {
      "type": "readers.las",
      "filename": "raw_scan.laz"
    },
    {
      "type": "filters.reprojection",
      "in_srs": "EPSG:4326",
      "out_srs": "EPSG:32633"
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
      "type": "filters.smrf"
    },
    {
      "type": "writers.las",
      "filename": "cleaned_scan.laz",
      "compression": "laszip"
    }
  ]
}
```

Execute-o com um único comando:

```bash
pdal pipeline workflow.json
```

É exatamente nesse tipo de fluxo de trabalho declarativo que o PDAL se destaca: o mesmo arquivo JSON pode ser aplicado a centenas de tiles, versionado no controle de versão e compartilhado com sua equipe.

## Conclusão

O PDAL oferece um framework robusto e independente de formato para processar dados de nuvens de pontos. Seu modelo de pipeline transforma fluxos de trabalho LiDAR complexos em receitas declarativas e reproduzíveis, enquanto as ferramentas de linha de comando tornam a inspeção e a conversão rápidas e sem esforço. Combinado com os bindings para Python e o NumPy, o PDAL se integra perfeitamente a pipelines de análise de dados.

Se você só precisa ler e gravar arquivos LAS/LAZ, uma biblioteca mais leve como `laspy` pode ser suficiente; para geometria 3D e registro, `Open3D` é uma opção melhor. Mas quando sua tarefa é **traduzir formatos** ou **criar fluxos de processamento repetíveis** em escala, o PDAL é a ferramenta ideal para trabalhar com LiDAR e dados de nuvens de pontos.
