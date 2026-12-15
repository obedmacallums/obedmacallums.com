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
description: "Uma introdução prática ao PDAL (Point Data Abstraction Library) para processar nuvens de pontos LiDAR. Aprenda o modelo de pipeline, execute filtros pela linha de comando e em JSON e integre o PDAL com Python e NumPy."
translationOf: "pdal-point-clouds"
sourceHash: "e1f78d50f2a24ea8540678bc94e2a0439ecfa1c617e5b9c97abb7d81d483c55d"
translatedAt: "2026-12-15T01:51:35.768Z"
---

O **PDAL** (Point Data Abstraction Library) é uma biblioteca de código aberto para converter e processar dados de nuvens de pontos. Se você já trabalha com formatos como **.LAS** e **.LAZ**, o PDAL é o próximo passo natural quando precisa criar fluxos de processamento reproduzíveis: reprojetar coordenadas, remover outliers, classificar o solo ou converter entre dezenas de formatos. Neste artigo, exploramos o modelo de pipeline do PDAL, suas ferramentas de linha de comando e como usá-lo a partir do Python.

## Índice

## O que é o PDAL?

O PDAL é uma biblioteca C++ (com interface de linha de comando e bindings para Python) projetada em torno de uma ideia simples, mas poderosa: o processamento de nuvens de pontos como um **pipeline** de estágios. Ele suporta a leitura e a escrita de mais de 30 formatos — incluindo LAS, LAZ, PLY, E57, COPC e texto — e oferece um grande catálogo de filtros para operações geométricas e estatísticas.

Ele costuma ser comparado a duas outras ferramentas que você talvez já conheça:

- **laspy**: excelente para ler e escrever arquivos LAS/LAZ em baixo nível no Python, mas não é um framework de processamento.
- **Open3D**: focado em geometria 3D, registro e visualização.

O PDAL ocupa um lugar diferente: ele é especializado em **conversão de formatos** e **fluxos de processamento em lote**, o que faz dele o GDAL do mundo das nuvens de pontos.

## Instalação

A forma recomendada de instalar o PDAL junto com seus bindings para Python é pelo Conda, que cuida das dependências nativas para você:

```bash
# Instala o PDAL e os bindings para Python via conda-forge
conda install -c conda-forge pdal python-pdal
```

Os bindings para Python também estão disponíveis no PyPI, mas observe que eles exigem uma instalação do PDAL já existente no seu sistema:

```bash
# Requer que a biblioteca nativa do PDAL esteja instalada antes
pip install pdal
```

Você pode verificar a instalação e conferir os estágios disponíveis com:

```bash
pdal --version
pdal --drivers   # Lista os readers, filters e writers disponíveis
```

## Conceito central: o pipeline

Tudo no PDAL gira em torno do **pipeline**, uma sequência ordenada de estágios pela qual os pontos fluem:

```text
readers  →  filters  →  writers
```

- Os **readers** carregam pontos de uma origem (por exemplo, `readers.las`).
- Os **filters** transformam, classificam ou removem pontos (por exemplo, `filters.reprojection`).
- Os **writers** salvam os pontos processados em um destino (por exemplo, `writers.las`).

Um pipeline é descrito de forma declarativa em **JSON**. Isso torna os fluxos reproduzíveis, versionáveis e fáceis de compartilhar.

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
# Converte LAZ em LAS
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

Mantenha apenas os pontos dentro de uma bounding box ou de um polígono:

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

Detecte e marque outliers estatísticos e depois descarte-os:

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

Os bindings para Python permitem executar pipelines programaticamente e acessar os resultados como **arrays estruturados do NumPy**, o que torna o PDAL um complemento natural para o ecossistema científico do Python.

```python
import pdal
import json

# Define o pipeline como um dict do Python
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

# Cria e executa o pipeline
pipeline = pdal.Pipeline(json.dumps(pipeline_def))
count = pipeline.execute()
print(f"Processed {count} points")

# Acessa os resultados como arrays do NumPy
arrays = pipeline.arrays
points = arrays[0]

print(f"Available dimensions: {points.dtype.names}")
print(f"First point X, Y, Z: {points['X'][0]}, {points['Y'][0]}, {points['Z'][0]}")
```

Como `points` é um array estruturado do NumPy, você pode calcular estatísticas, filtrar dimensões ou passar os dados diretamente para outras bibliotecas:

```python
import numpy as np

# Calcula o intervalo de elevação
z = points["Z"]
print(f"Min Z: {z.min():.2f}, Max Z: {z.max():.2f}, Mean Z: {z.mean():.2f}")
```

## Exemplo prático

Vamos combinar vários estágios em um fluxo realista de ponta a ponta. O pipeline a seguir lê um arquivo LAZ, o reprojeta para uma zona UTM, remove outliers estatísticos, classifica o solo e grava o resultado limpo de volta em LAZ:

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

É exatamente nesse tipo de fluxo declarativo que o PDAL brilha: o mesmo arquivo JSON pode ser aplicado a centenas de tiles, versionado no controle de versão e compartilhado com a sua equipe.

## Conclusão

O PDAL oferece um framework robusto e independente de formato para processar dados de nuvens de pontos. Seu modelo de pipeline transforma fluxos complexos de LiDAR em receitas declarativas e reproduzíveis, enquanto as ferramentas de linha de comando tornam a inspeção e a conversão rápidas muito fáceis. Combinado com os bindings para Python e o NumPy, o PDAL se integra perfeitamente a pipelines de análise de dados.

Se você só precisa ler e escrever arquivos LAS/LAZ, uma biblioteca mais leve como `laspy` pode ser suficiente; para geometria 3D e registro, o `Open3D` é mais adequado. Mas quando a sua tarefa é **converter formatos** ou **criar fluxos de processamento reproduzíveis** em escala, o PDAL é a ferramenta ideal para trabalhar com LiDAR e dados de nuvens de pontos.
