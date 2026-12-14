---
author: Obed Macallums
pubDatetime: 2026-08-16T10:00:00Z
title: "COPC: Cloud Optimized Point Clouds para streaming de LiDAR"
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
description: "Um guia prático sobre o COPC (Cloud Optimized Point Cloud), o formato baseado em LAZ 1.4 que permite fazer streaming de enormes conjuntos de dados LiDAR via HTTP sem baixá-los. Conheça sua estrutura interna, como criar arquivos COPC com PDAL e Untwine, como consultá-los remotamente a partir do Python e como ele se compara ao formato EPT do Entwine."
translationOf: "copc-cloud-optimized-point-clouds"
sourceHash: "27100fbf7e99b1f92791a2f284a6bc6b77b92f683e9a6d1426ae7b4f6a125a40"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Você tem um arquivo **.LAZ** de 50 GB parado em um bucket S3. Um usuário quer inspecionar apenas um quarteirão da cidade dentro dele. Com um arquivo LAZ comum não tem jeito: você baixa os 50 GB, descompacta tudo e joga fora 99,99% dos pontos. O **COPC** (Cloud Optimized Point Cloud) resolve exatamente esse problema, e faz isso sem inventar um formato novo — um arquivo COPC continua sendo um arquivo LAZ perfeitamente válido. Neste artigo vamos ver como ele funciona por dentro, como produzir e consumir arquivos COPC com PDAL e Python, e como ele se relaciona com o formato EPT, mais antigo, do Entwine.

## Índice

## O problema das nuvens de pontos na nuvem

Formatos como [.LAS e .LAZ](/posts/las-laz-format) foram projetados numa época em que as nuvens de pontos viviam em discos locais. O LAZ comprime muito bem — muitas vezes fica 80% menor que o LAS —, mas compressão sozinha não torna um arquivo *utilizável* pela rede. Os bytes de um arquivo LAZ convencional ficam dispostos na ordem em que o sensor ou o software de processamento os produziu, sem nenhuma relação entre a posição de um ponto no arquivo e sua posição no espaço.

Isso tem duas consequências:

- **Sem acesso espacial**: para encontrar os pontos dentro de uma bounding box, você precisa ler todos os pontos.
- **Sem nível de detalhe**: para desenhar uma visão geral grosseira do conjunto de dados, você ainda precisa ler todos os pontos.

O mundo raster resolveu isso há anos com o **COG** (Cloud Optimized GeoTIFF): mantenha o mesmo formato, reorganize os bytes internamente, adicione um índice e deixe que os clientes busquem apenas os intervalos de bytes de que precisam usando requisições HTTP de intervalo (range requests). O COPC é essa mesma ideia aplicada ao LiDAR.

## O que é COPC?

O **COPC** é uma especificação aberta publicada em 2021 pela [Hobu, Inc.](https://hobu.co) — o mesmo grupo por trás do [PDAL](/posts/pdal-point-clouds). Sua definição é notavelmente compacta:

> Um arquivo COPC é um arquivo LAZ 1.4 que armazena os dados de pontos organizados em uma octree agrupada (clustered octree), descrita por uma VLR no cabeçalho do arquivo.

Duas propriedades decorrem dessa definição, e ambas importam:

1. **Continua sendo um arquivo LAZ.** Qualquer leitor capaz de lidar com LAZ 1.4 com chunks variáveis consegue ler um arquivo `.copc.laz` sequencialmente e obter todos os pontos, ignorando completamente a octree. Não há caminho alternativo para manter nem uma segunda cópia dos seus dados.
2. **É um único arquivo.** O índice fica dentro do arquivo, não ao lado dele. Um objeto no bucket, uma URL, uma única coisa para versionar e colocar em cache.

Como o índice da octree registra o offset exato em bytes e o tamanho de cada nó, um cliente que *entende* COPC pode emitir requisições HTTP de intervalo apenas para os nós que cobrem a área e a resolução que lhe interessam. Sem servidor de tiles, sem banco de dados, sem serviço de pré-processamento — um arquivo estático servido por HTTP simples é suficiente.

## Anatomia de um arquivo COPC

A especificação define três requisitos obrigatórios que distinguem um arquivo COPC organizado de um arquivo LAZ 1.4 comum.

### Point Data Record Format 6, 7 ou 8

Um arquivo COPC **deve** conter apenas os Point Data Record Formats **6, 7 ou 8** do ASPRS LAS. Esses são os formatos do LAS 1.4 — o PDRF 6 é o formato base, o 7 adiciona RGB e o 8 adiciona RGB mais infravermelho próximo. Os PDRFs mais antigos (0–5) não são permitidos, o que mantém os leitores simples e garante recursos modernos como 256 valores de classificação e numeração estendida de retornos.

### A VLR `info`

| User ID | Record ID | Tamanho |
| ------- | --------- | ---- |
| `copc`  | `1`       | 160 bytes |

A VLR `info` **deve** existir e **deve** ser a primeira VLR do arquivo, começando no offset de byte **375** — logo após o cabeçalho LAS 1.4. Essa posição fixa é proposital: um cliente pode obter o cabeçalho e todo o descritor do índice em uma única requisição de intervalo pequena antes de decidir o que mais buscar.

Seus 160 bytes descrevem a octree:

```c
struct CopcInfo
{
  // Coordenadas reais (sem escala) do centro da octree
  double center_x;
  double center_y;
  double center_z;

  // Distância perpendicular do centro até qualquer lado do nó raiz
  double halfsize;

  // Espaçamento entre pontos no nó raiz.
  // Este valor é reduzido pela metade a cada nível da octree
  double spacing;

  // Offset no arquivo da primeira página de hierarquia e seu tamanho em bytes
  uint64_t root_hier_offset;
  uint64_t root_hier_size;

  // Mínimo e máximo de GPSTime
  double gpstime_minimum;
  double gpstime_maximum;

  // Deve ser 0
  uint64_t reserved[11];
};
```

O campo `spacing` é o que torna possíveis as consultas por nível de detalhe. O nó raiz contém uma amostra esparsa de todo o conjunto de dados, com pontos a aproximadamente `spacing` unidades de distância; cada nível abaixo reduz essa distância pela metade. Assim, a resolução disponível no nível *n* é `spacing / 2ⁿ`, e um cliente que quer resolução de 1 metro simplesmente para de descer quando chega a esse nível.

### A VLR `hierarchy`

| User ID | Record ID |
| ------- | --------- |
| `copc`  | `1000`    |

A VLR `hierarchy` também **deve** existir. Ela armazena a própria octree como uma ou mais *páginas*, para que hierarquias grandes possam ser buscadas de forma incremental em vez de todas de uma vez. Cada nó é endereçado por uma `VoxelKey`:

```c
struct VoxelKey
{
  // Um valor < 0 indica uma VoxelKey inválida
  int32_t level;
  int32_t x;
  int32_t y;
  int32_t z;
}
```

E cada entrada em uma página de hierarquia tem 32 bytes fixos:

```c
struct Entry
{
  // Chave da octree dos dados aos quais esta entrada corresponde
  VoxelKey key;

  // Offset absoluto para o chunk de dados se pointCount > 0.
  // Offset absoluto para uma página de hierarquia filha se pointCount for -1.
  // 0 se pointCount for 0.
  uint64_t offset;

  // Tamanho do chunk de dados em bytes (comprimido) se pointCount > 0.
  // Tamanho da página de hierarquia se pointCount for -1.
  // 0 se pointCount for 0.
  int32_t byteSize;

  // Se > 0, o número de pontos no chunk de dados.
  // Se -1, as informações deste nó estão em outra página de hierarquia.
  // Se 0, não existem dados de pontos para esta chave (os filhos ainda podem ter dados).
  int32_t pointCount;
}
```

Como cada entrada tem exatamente 32 bytes, o número de entradas em uma página é simplesmente `page_size / 32`. O caso `pointCount == -1` é o mecanismo de paginação: em vez de um chunk de pontos, o offset aponta para outra página de hierarquia, que o leitor só busca se precisar descer por aquele ramo.

Juntando tudo, o caminho de leitura é: buscar os bytes 0–535 para obter o cabeçalho e a VLR `info` → buscar a página de hierarquia raiz → percorrer a octree em memória, descartando os nós fora dos seus limites ou abaixo da resolução desejada → emitir requisições de intervalo exatamente para os chunks que sobraram → descompactar cada chunk com o LASzip.

## Criando arquivos COPC

### Com PDAL

Se você já usa pipelines do PDAL, produzir COPC é uma mudança de uma linha: troque `writers.las` por `writers.copc`.

```json
[
  "input.laz",
  {
    "type": "writers.copc",
    "filename": "output.copc.laz"
  }
]
```

O writer aceita várias entradas, então você pode mesclar um diretório de tiles em um único arquivo COPC de uma só vez:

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

Vale a pena conhecer duas opções. `forward` preserva campos do cabeçalho do arquivo de origem — principalmente os valores de escala e offset, que você quase sempre vai querer manter para que a precisão não seja degradada silenciosamente:

```json
{
  "type": "writers.copc",
  "filename": "output.copc.laz",
  "forward": "all"
}
```

E `a_srs` define o sistema de referência espacial na saída, caso a entrada não tenha um.

Lembre-se de que o COPC exige PDRF 6, 7 ou 8. Se a sua origem for um arquivo LAS 1.2 mais antigo com PDRF 3, o writer cuida da conversão, mas os atributos que só existem nos formatos mais novos receberão valores padrão.

Você pode encadear qualquer um dos filtros vistos no [artigo sobre PDAL](/posts/pdal-point-clouds) antes de escrever — um pipeline de produção realista geralmente limpa e reprojeta os dados antes de indexá-los:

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

Reprojetar para **EPSG:3857** é uma escolha comum aqui justamente porque a maioria dos visualizadores web espera Web Mercator.

### Com Untwine

O writer do PDAL constrói a octree em memória, o que vira um problema à medida que os conjuntos de dados crescem. Para construções realmente massivas — de centenas de milhões a bilhões de pontos —, a Hobu oferece o [Untwine](https://github.com/hobuinc/untwine), um construtor de COPC dedicado e out-of-core, capaz de indexar qualquer coisa que o PDAL consiga ler:

```bash
conda install -c conda-forge untwine

untwine -i some_directory_of_input_files -o output.copc.laz
```

O Untwine é licenciado sob GPLv3, então vale a pena verificar isso em relação aos requisitos do seu projeto. Como regra geral: use `writers.copc` quando o trabalho couber tranquilamente na RAM e você quiser mantê-lo dentro de um pipeline existente, e o Untwine quando não couber.

### Inspecionando e validando

O `pdal info` funciona com arquivos COPC como com qualquer outro, e os metadados vão mostrar as VLRs do COPC:

```bash
pdal info output.copc.laz
pdal info --stats output.copc.laz
```

A verificação visual mais rápida é o [viewer.copc.io](https://viewer.copc.io) — arraste o arquivo para a página, ou aponte para uma URL, e ele renderiza direto no navegador.

## Lendo COPC remotamente

É aqui que o formato faz jus ao nome. As duas ferramentas abaixo buscam **apenas** os bytes de que precisam; nenhuma delas baixa o arquivo.

### Com PDAL

O `readers.copc` aceita caminhos remotos — HTTP, AWS, Google, Azure e Dropbox:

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

Esse pipeline extrai uma pequena vizinhança de um conjunto de dados remoto e a grava localmente. As opções que importam para leituras remotas:

- **`bounds`** — a extensão a selecionar, em 2 ou 3 dimensões. Se omitida, significa o conjunto de dados inteiro.
- **`polygon`** — um polígono de recorte em WKT, opcionalmente seguido de `/` e um sistema de referência espacial. Pode ser especificado mais de uma vez; nesse caso, os polígonos são tratados como um único multipolígono.
- **`resolution`** — limita quais níveis da pirâmide são buscados, nas unidades dos dados. Esse é o controle de nível de detalhe: defina como `2.0` e o leitor para de descer quando os pontos estiverem a cerca de 2 unidades de distância. O padrão é sem limite.
- **`requests`** — número de threads de trabalho emitindo requisições HTTP. O padrão é `15`. Mais não é automaticamente melhor: uma conexão rápida pode buscar dados mais rápido do que o PDAL consegue processá-los, o que só aumenta o uso de memória.

Combinar `resolution` com `bounds` é o caso mais comum em trabalho interativo — uma olhada grosseira em uma área específica custa só um punhado de requisições de intervalo:

```json
{
  "type": "readers.copc",
  "filename": "https://example.com/city.copc.laz",
  "bounds": "([500000, 501000], [4500000, 4501000])",
  "resolution": 2.0
}
```

### Com laspy

O [laspy](/posts/las-laz-format) traz um `CopcReader` dedicado. Ele exige o backend **lazrs**, e o pacote `requests` para fontes HTTP:

```bash
pip install laspy[lazrs] requests
```

Abrindo um arquivo remoto e consultando um subconjunto espacial:

```python
import numpy as np
from laspy import Bounds, CopcReader

url = "https://s3.amazonaws.com/hobu-lidar/autzen-classified.copc.laz"

with CopcReader.open(url) as reader:
    # O cabeçalho fica disponível imediatamente — só algumas centenas de bytes
    # foram transferidas até este ponto
    print(f"Total points in file: {reader.header.point_count}")
    print(f"Bounds: {reader.header.mins} to {reader.header.maxs}")

    # Monta uma consulta que cobre o quadrante inferior esquerdo
    sizes = reader.header.maxs - reader.header.mins
    query_bounds = Bounds(
        mins=reader.header.mins,
        maxs=reader.header.mins + sizes / 2,
    )
    # Mantém todo o intervalo vertical
    query_bounds.maxs[2] = reader.header.maxs[2]

    points = reader.query(query_bounds)
    print(f"Points fetched: {len(points)}")
    print(f"That is {len(points) / reader.header.point_count * 100:.2f}% of the file")
```

O `query()` aceita três argumentos opcionais, e cada um deles reduz a quantidade de bytes que trafega pela rede:

```python
# Apenas subconjunto espacial
points = reader.query(bounds=query_bounds)

# Subconjunto espacial em uma resolução alvo (em unidades dos dados)
points = reader.query(bounds=query_bounds, resolution=1.0)

# Níveis explícitos da octree — o nível 0 é a visão geral mais grosseira
points = reader.query(level=0)
points = reader.query(level=range(0, 3))
```

Observe que `Bounds` também pode ser 2D; nesse caso, todos os valores de Z são considerados:

```python
query_bounds = Bounds(
    mins=reader.header.mins[:2],
    maxs=(reader.header.mins + sizes / 2)[:2],
)
```

A partir daí, salvar o resultado é laspy comum:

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

Como os pontos retornados são um registro que leva em conta a escala e é apoiado em NumPy, tudo o que você normalmente faria com laspy ou NumPy continua valendo — filtrar por classificação, calcular estatísticas ou alimentar um modelo como os do [artigo sobre PointNet++](/posts/semantic-segmentation-pointnet-plus-plus) com o array.

## Servindo COPC via HTTP

Não existe servidor de COPC. Você envia o arquivo para um object storage e pronto — mas dois detalhes precisam estar certos, ou os clientes vão falhar silenciosamente.

**As requisições de intervalo precisam ser suportadas.** S3, Google Cloud Storage, Azure Blob Storage e Cloudflare R2 respeitam o cabeçalho `Range` por padrão. Algumas CDNs e proxies reversos não, então verifique:

```bash
curl -I -H "Range: bytes=0-374" https://example.com/data.copc.laz
```

Uma resposta correta retorna `206 Partial Content` com um cabeçalho `Content-Range`. Um `200` com o arquivo inteiro significa que as requisições de intervalo não estão funcionando, e todo cliente vai acabar baixando tudo.

**O CORS precisa permitir o cabeçalho `Range` e expor os cabeçalhos de resposta**; caso contrário, os visualizadores baseados em navegador ficam bloqueados, mesmo que o `curl` funcione perfeitamente. Uma configuração mínima de CORS no S3:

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

Em produção, restrinja `AllowedOrigins` ao seu domínio real.

Para visualizar no navegador, o [viewer.copc.io](https://viewer.copc.io) aceita uma URL diretamente e é a forma mais rápida de confirmar que um deploy funciona. Para incorporar na sua própria aplicação, tanto o [Potree](https://github.com/potree/potree) quanto o [loaders.gl](https://loaders.gl/) (que alimenta o deck.gl) leem COPC.

## Entwine e EPT: o antecessor

O COPC não surgiu do nada. Sua organização de dados é modelada diretamente no **EPT** (Entwine Point Tile), o formato produzido pelo [Entwine](https://github.com/connormanning/entwine), escrito por Connor Manning — também da Hobu. A estrutura `VoxelKey` da especificação do COPC é explicitamente o mesmo esquema de endereçamento de octree que o EPT usa.

O Entwine indexa qualquer coisa que o PDAL consiga ler e foi feito para conjuntos de dados de centenas de bilhões de pontos:

```bash
conda create --yes --name entwine --channel conda-forge entwine
conda activate entwine

entwine build \
    -i https://data.entwine.io/red-rocks.laz \
    -o ~/entwine/red-rocks
```

A diferença crucial está no que sai do processo. O Entwine grava um **diretório**: um arquivo de metadados `ept.json` mais uma árvore com milhares — às vezes milhões — de pequenos arquivos de nós. O COPC empacota essa mesma octree em um **único arquivo**, como dados LAZ com chunks variáveis e a hierarquia em uma VLR.

A especificação lista as diferenças concretas:

- O COPC não tem `ept.json`; essas informações ficam no cabeçalho LAS e nas VLRs.
- O COPC não oferece um equivalente ao `ept-sources.json`, então metadados por arquivo de origem não são suportados atualmente.
- O COPC só suporta o formato de pontos LAZ — o EPT também permite arranjos binários de pontos.
- Os chunks do COPC armazenam apenas dados de pontos como LAZ; os nós LAZ do EPT são arquivos LAZ completos, cada um com seu próprio cabeçalho e VLRs.

### Qual deles usar?

| | **COPC** | **EPT / Entwine** |
| --- | --- | --- |
| Saída | Um arquivo `.copc.laz` | Diretório com muitos arquivos |
| Metadados | Cabeçalho LAS + VLRs | `ept.json` |
| Armazenamento de pontos | Apenas LAZ | LAZ ou binário |
| Metadados de origem | Não suportado | `ept-sources.json` |
| Distribuição | Copiar um objeto | Sincronizar uma árvore inteira |
| Cache em CDN | Simples | Muitos objetos para cachear |
| Versionamento | Um arquivo para versionar | Diffs de diretório |

Para trabalhos novos, **use COPC**. Um único arquivo é mais fácil de mover, cachear, versionar e entender, e o formato tem amplo suporte de ferramentas. A adoção confirma isso: agências nacionais de mapeamento do Canadá, da Suécia, da Nova Zelândia e o IGN da França adotaram o COPC como formato principal de disseminação, e o QGIS o usa como seu formato de trabalho pronto para renderização de nuvens de pontos. Há ferramentas para ele no PDAL, laspy, Potree, LAStools, OpenDroneMap, loaders.gl, FME e Agisoft.

Use EPT quando você já tiver investido nele — pipelines existentes, conjuntos de dados existentes ou a necessidade dos metadados por origem que o COPC ainda não oferece. A migração é simples quando você decidir mudar, já que o PDAL lê EPT nativamente:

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

## Limitações

O COPC não é uma resposta universal, e vale a pena deixar claro onde ele para:

- **O suporte de ferramentas ainda é irregular fora do mundo geoespacial.** Os setores de GIS, nuvem, infraestrutura e patrimônio o adotaram, mas pipelines convencionais de BIM — Revit, Navisworks — não leem COPC.
- **Apenas PDRF 6/7/8.** Formatos de pontos LAS mais antigos precisam ser convertidos, e fluxos de trabalho que dependem de particularidades de PDRFs específicos precisam ser verificados.
- **Sem metadados por origem.** Se você precisa rastrear os pontos até a linha de voo ou o arquivo de varredura original, o `ept-sources.json` do EPT ainda leva vantagem.
- **Construir o índice custa tempo e memória.** É um custo único, mas em conjuntos de dados grandes ele é real — e é exatamente por isso que o Untwine existe.
- **É um índice, não uma melhoria de compressão.** Um arquivo COPC tem aproximadamente o tamanho do arquivo LAZ equivalente. O ganho está nos padrões de acesso, não no armazenamento.

## Conclusão

O COPC é uma ideia pequena e bem executada. Ao reorganizar um arquivo LAZ 1.4 em uma octree agrupada e descrever essa octree em uma VLR de 160 bytes em um offset fixo, ele transforma qualquer servidor de arquivos estáticos em um serviço de streaming de nuvens de pontos — e continua sendo um arquivo LAZ válido que ferramentas mais antigas conseguem ler do início ao fim.

Se você já trabalha com [LAS e LAZ](/posts/las-laz-format) e processa dados com o [PDAL](/posts/pdal-point-clouds), adotá-lo é um passo realmente pequeno: troque um writer, envie o resultado e verifique sua configuração de CORS. Em troca, você ganha a possibilidade de passar para alguém a URL de um conjunto de dados de 50 GB e fazer com que essa pessoa abra a parte que lhe interessa em menos de um segundo.
