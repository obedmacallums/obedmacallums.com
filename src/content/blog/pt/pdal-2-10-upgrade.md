---
author: Obed Macallums
pubDatetime: 2026-12-22T13:24:58Z
title: "Atualizando pipelines do PDAL para a 2.10: o que mudou para fluxos de trabalho em Python"
featured: false
draft: false
tags:
  - pdal
  - point-cloud
  - lidar
  - python
  - gis
description: "Um guia prático para migrar pipelines do PDAL e os bindings Python para o PDAL 2.10. Saiba quais mudanças podem alterar seus resultados (views vazias, limitação da altura acima do solo, parsing de expressões, normais), quais novos estágios vale a pena adotar e como criar um teste de regressão que compara os resultados antes e depois da atualização."
translationOf: "pdal-2-10-upgrade"
sourceHash: "9494c298fd42cd698392c2236e6571606a96bbeabb3990d7c7871195b33487a9"
translatedAt: "2026-12-22T13:40:31.340Z"
---

O PDAL 2.10.0 foi lançado no início de 2026. A maior parte são adições: novos filtros, novas opções e muitas correções de bugs. Mas algumas mudanças afetam comportamentos dos quais pipelines existentes dependem, como a forma como point views vazias passam por um pipeline e como a altura acima do solo é limitada. Se você roda o PDAL a partir do Python, essas mudanças aparecem como um resultado diferente em `pipeline.arrays` ou números ligeiramente diferentes nas suas saídas, e não como um erro. Este guia percorre as mudanças que importam para fluxos de trabalho em Python, mostra como ajustar seus pipelines e cria um pequeno teste de regressão para que a atualização seja algo que você pode medir, e não algo que você torce para que funcione.

Este post pressupõe que você conhece o básico de pipelines do PDAL, apresentado em [Processing Point Clouds with PDAL](/posts/pdal-point-clouds/). Tudo aqui foi verificado no código-fonte do PDAL nas tags `2.9.0`, `2.9.3` e `2.10.0`. Essa distinção importa porque vários recursos listados nas notas da 2.10 já tinham sido incluídos (backport) nas versões de correção 2.9.x.

## Índice

## O que há no PDAL 2.10

As notas de lançamento da 2.10.0 reúnem dezenas de pull requests. Para quem usa pipelines em Python, as mudanças se dividem em três grupos:

| Mudança | Onde aparece primeiro | Efeito nos pipelines existentes |
| --- | --- | --- |
| Filtros ignoram views vazias | Versões de correção 2.9.x, refinado na 2.10 | `pipeline.arrays` pode ser uma lista vazia |
| `filters.hag_dem` `min_clamp` / `max_clamp` / `class` | Versões de correção 2.9.x | Valores negativos de HAG são limitados a aproximadamente zero |
| `filters.smrf` `ground_class` / `other_class`, `class` em `hag_nn` e `hag_delaunay` | Versões de correção 2.9.x | Nenhum, a menos que você os use |
| `filters.radiusassign` | Versões de correção 2.9.x | Novo estágio |
| Correções no parser de expressões (parênteses, texto sobrando no final) | 2.10 | Algumas expressões são interpretadas de outra forma ou agora geram um erro |
| Opção `radius` em `filters.normal` | 2.10 | `knn` e `radius` não podem ser combinados |
| Saída de `filters.georeference` marcada como `EPSG:4978` | 2.10 | A saída agora tem uma referência espacial |
| Bandas de percentil em `writers.gdal` (`p<N>`) | 2.10 | Novos tipos de saída em `binmode` |
| Detecção de mudanças com `filters.m3c2` | 2.10 | Novo estágio |
| A versão mínima do GDAL é 3.8 | Versões de correção 2.9.x | Afeta apenas compilações a partir do código-fonte |

Se você está atualizando a partir da 2.9.3, o primeiro grupo já está na sua instalação. Se está atualizando a partir da 2.8 ou da 2.9.0, tudo na tabela é novidade para você.

## Instalando a 2.10 junto com sua versão atual

Não atualize no mesmo ambiente. Crie um ambiente separado para poder rodar os mesmos pipelines com a versão antiga e a nova lado a lado:

```bash
# Keep your current environment (e.g. "pdal29") untouched
conda create -n pdal210 -c conda-forge "pdal>=2.10" python-pdal pytest
conda activate pdal210

pdal --version
```

Os bindings Python são versionados separadamente da biblioteca C++: o `pdal` no PyPI está na 3.5.x e funciona com qualquer biblioteca PDAL a partir da 2.7. Verifique as duas a partir do Python:

```python
import json
import pathlib

import numpy as np
import pdal

print("python-pdal:", pdal.__version__)
print("PDAL library:", pdal.info.version)

# pdal.info is a SimpleNamespace, not a dict
PDAL_VERSION = (pdal.info.major, pdal.info.minor)
print("Running on PDAL 2.10 or newer:", PDAL_VERSION >= (2, 10))
```

Observe que `pdal.info` é um `types.SimpleNamespace` com os atributos `version`, `major`, `minor` e `patch`, então `pdal.info["version"]` gera um `TypeError`.

## Passo 1: Capture uma linha de base antes de atualizar

Você precisa de um registro do que seus pipelines produzem hoje antes de mudar qualquer coisa. Em vez de guardar os arquivos de saída completos, guarde uma **impressão digital** (fingerprint) de cada resultado: contagem de pontos, estatísticas por dimensão e o histograma de classificação. Isso é pequeno o bastante para fazer commit junto com seus pipelines e detalhado o bastante para detectar as mudanças descritas abaixo.

Comece com uma função auxiliar que executa um pipeline e sempre retorna um único array estruturado, mesmo quando o PDAL retorna várias views ou nenhuma:

```python
def run_pipeline(spec):
    """Execute a PDAL pipeline (JSON string) and return one structured array."""
    pipeline = pdal.Pipeline(spec)
    pipeline.execute()

    # A pipeline can return several views (e.g. after filters.splitter),
    # one empty view, or, since the empty-view changes, no view at all.
    arrays = [arr for arr in pipeline.arrays if len(arr) > 0]
    if not arrays:
        return np.zeros(0, dtype=[("X", "f8"), ("Y", "f8"), ("Z", "f8")])
    return np.concatenate(arrays)
```

`pipeline.arrays` é construído a partir das views que o último estágio retorna: um array estruturado do NumPy por view. Views do mesmo pipeline compartilham o mesmo layout de pontos, então `np.concatenate` funciona com elas.

Agora a impressão digital:

```python
FINGERPRINT_DIMS = ("X", "Y", "Z", "Intensity", "HeightAboveGround")


def fingerprint(points):
    """Summarize a structured array so two runs can be compared."""
    summary = {"count": int(len(points)), "dims": {}, "classes": {}}
    if len(points) == 0:
        return summary

    for name in FINGERPRINT_DIMS:
        if name not in points.dtype.names:
            continue
        values = points[name].astype(np.float64)
        summary["dims"][name] = {
            "min": float(values.min()),
            "max": float(values.max()),
            "mean": float(values.mean()),
            "std": float(values.std()),
            "negative": int((values < 0).sum()),
        }

    if "Classification" in points.dtype.names:
        classes, counts = np.unique(points["Classification"], return_counts=True)
        summary["classes"] = {str(int(c)): int(n) for c, n in zip(classes, counts)}

    return summary
```

O contador `negative` está ali de propósito: é com ele que você vai detectar a mudança na altura acima do solo.

Por fim, um script que executa todos os pipelines de um diretório e grava as impressões digitais em um arquivo JSON nomeado com a versão do PDAL:

```python
PIPELINE_DIR = pathlib.Path("pipelines")


def capture(pipeline_dir, out_dir=pathlib.Path("baselines")):
    out_dir.mkdir(exist_ok=True)
    results = {}
    for path in sorted(pipeline_dir.glob("*.json")):
        points = run_pipeline(path.read_text())
        results[path.name] = fingerprint(points)
        print(f"{path.name}: {results[path.name]['count']} points")

    out_file = out_dir / f"pdal-{pdal.info.version}.json"
    out_file.write_text(json.dumps(results, indent=2, sort_keys=True))
    return out_file
```

Pipelines que terminam em um writer ainda retornam suas views para o Python, então você não precisa remover os writers. Rode `capture(PIPELINE_DIR)` uma vez no ambiente antigo e uma vez no novo, e você terá dois arquivos para comparar.

## Passo 2: Mudanças de comportamento que podem alterar seus resultados

### Views vazias não chegam mais aos filtros

Esta é a mudança com maior chance de quebrar código Python. No PDAL 2.9.0, `Filter::run` retornava a view que recebia mesmo quando ela estava vazia, e alguns filtros travavam com entrada vazia (a issue #4769 relatou um segfault depois de um reader que não retornava pontos). A partir das versões de correção 2.9.x, e com refinamentos na 2.10, `StageRunner::run` **simplesmente não executa um filtro** quando sua entrada tem zero pontos. O filtro ignorado não retorna nenhuma view, e o log de depuração registra que o filtro não foi aplicado.

Você pode ver o efeito com um filtro de intervalo que remove tudo, seguido de outro filtro:

```python
INPUT_LAZ = "input.laz"

empty_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": INPUT_LAZ},
        {"type": "filters.range", "limits": "Classification[99:99]"},
        {"type": "filters.outlier", "method": "statistical", "mean_k": 8, "multiplier": 2.0},
    ]
})

empty_pipeline = pdal.Pipeline(empty_spec)
empty_count = empty_pipeline.execute()
print("points:", empty_count, "views:", len(empty_pipeline.arrays))
```

O `filters.range` ainda produz uma view vazia, mas o `filters.outlier` a recebe, é ignorado e não retorna nada. Como `filters.outlier` é o último estágio, `pipeline.arrays` é uma lista vazia. Código que lê `empty_pipeline.arrays[0]` diretamente, e que funcionava antes, agora gera um `IndexError`. Verifique a lista primeiro:

```python
points = empty_pipeline.arrays[0] if empty_pipeline.arrays else None
print("first view:", None if points is None else len(points))
```

Sempre proteja o acesso a `arrays[0]`, ou use uma função auxiliar como a `run_pipeline` acima, que normaliza o resultado. Dois detalhes relacionados:

- Se a opção `where` de um filtro não corresponde a nenhum ponto, mas a view em si não está vazia, o filtro é ignorado e os pontos não correspondentes passam inalterados. Esse caso é seguro.
- Um pipeline cujo último estágio é um **writer** ainda recebe uma view (vazia), porque writers não são filtros. O `writers.gdal` vai lançar `Unable to write GDAL data with no points for output.` a menos que você defina `"allow_empty": true`.

Se você processa tiles em lote, vale a pena adicionar `"allow_empty": true` aos writers de raster para os tiles que um filtro de recorte ou de intervalo pode esvaziar.

### A altura acima do solo é limitada por padrão

O `filters.hag_dem` ganhou as opções `min_clamp`, `max_clamp`, `nodata_hag` e `class` durante a série 2.9.x. Elas estão listadas nas notas da 2.10, e é aí que quem atualiza a partir da 2.8 ou da 2.9.0 vai percebê-las. O padrão de `min_clamp` é `std::numeric_limits<double>::min()`, e em C++ esse é o **menor double positivo** (cerca de `2.2e-308`), não o mais negativo. O código de limitação é:

```cpp
hag = z - val;
if (val == m_bandNoData)
    hag = m_noDataHeight;
else if (hag < m_minClamp)
    hag = m_minClamp;
else if (hag > m_maxClamp)
    hag = m_maxClamp;
```

Assim, com as opções padrão, todo ponto abaixo da superfície do DEM recebe um HAG de aproximadamente zero em vez de um valor negativo. Se a sua lógica posterior usa valores negativos de HAG, por exemplo para marcar ruído baixo ou para avaliar a qualidade do DTM, defina `min_clamp` explicitamente:

```json
{
  "type": "filters.hag_dem",
  "raster": "dtm.tif",
  "min_clamp": -1000.0,
  "nodata_hag": 0.0
}
```

O contador `negative` da impressão digital para `HeightAboveGround` mostra isso imediatamente: a linha de base da 2.9.0 tem uma contagem diferente de zero, e a execução na 2.10 sem `min_clamp` tem zero.

A nova opção `class` (padrão `2`) também permite que `hag_dem`, `hag_nn` e `hag_delaunay` usem uma classe de solo diferente da ASPRS 2. Da mesma forma, o `filters.smrf` agora aceita `ground_class` (padrão `2`), `other_class` (padrão `1`) e `only_ground` (padrão `false`). Os padrões reproduzem o comportamento antigo, então você só precisa deles se o seu projeto usa um esquema de classes personalizado:

```json
[
  {
    "type": "filters.smrf",
    "ground_class": 2,
    "other_class": 1,
    "only_ground": true
  },
  {
    "type": "filters.hag_nn",
    "class": 2
  }
]
```

Com `only_ground: true`, o SMRF só grava a classificação dos pontos que detecta como solo e deixa as classes dos outros pontos intactas. Isso é útil quando você roda o SMRF em dados que já contêm classes de edificações ou vegetação.

### O parsing de expressões está mais rigoroso e corrigido

O PDAL 2.10 corrige uma regressão do parser com parênteses em expressões (#4921). O novo teste unitário verifica que estas três expressões selecionam 4, 4 e 5 pontos de uma rampa:

```text
(Y - 25) / 4 < 20
((Y - 25) / 4) < 20
((Y - 25) / 4) <= 20
```

Se você contornou o bug reescrevendo expressões, pode voltar à forma natural. A mesma mudança também adiciona uma verificação de fim de entrada: se sobrar texto depois de uma expressão válida, o `filters.expression` (e todo estágio que usa `where`) agora falha com um erro como `Found 'andsomeextra' following valid expression.` Erros de digitação que a 2.9 ignorava silenciosamente, como um `)` sobrando ou um `&&` escrito errado, agora interrompem o pipeline. Para encontrá-los sem processar nenhum dado, valide todos os pipelines. O `pdal pipeline --validate` termina com status 0 mesmo quando o pipeline é inválido e informa o resultado como JSON (`"valid": true` ou `"valid": false` mais um `error_detail`), então verifique a saída em vez do código de saída:

```bash
for f in pipelines/*.json; do
  result=$(pdal pipeline --validate "$f" 2>&1)
  echo "$result" | grep -q '"valid": true' || echo "INVALID: $f: $result"
done
```

### Normais por raio

O `filters.normal` agora pode encontrar vizinhos dentro de um raio fixo em vez dos k mais próximos. No código-fonte da 2.10, definir as duas opções é um erro:

```json
{
  "type": "filters.normal",
  "radius": 0.5,
  "always_up": true
}
```

Se você define `knn` explicitamente e adiciona `radius`, o estágio lança `Cannot set both knn and radius.` O `knn` padrão de 8 não conta como "definido", então você só precisa remover `knn` se ele aparecer no seu JSON. Quando você usa `knn`, o cálculo é o mesmo de antes: o filtro ainda solicita `knn + 1` vizinhos, porque o ponto consultado é retornado como seu próprio vizinho.

### A saída georreferenciada agora tem um SRS

O `filters.georeference` transforma pontos no referencial do scanner em coordenadas ECEF. Na 2.10, ele também define a referência espacial de saída como `EPSG:4978`, para que os writers e os estágios seguintes saibam o que são as coordenadas. O exemplo oficial ainda passa `in_srs` explicitamente para a reprojeção que vem depois, e mantê-lo ali não causa problema:

```json
[
  {
    "type": "filters.reprojection",
    "in_srs": "EPSG:4978",
    "out_srs": "EPSG:2154+5720"
  }
]
```

## Passo 3: Novos estágios que vale a pena adotar

### Rasters de percentil com writers.gdal

Na 2.10, o `writers.gdal` pode gravar bandas de percentil. Elas só funcionam em `binmode` (estatísticas dos pontos dentro de cada célula), então o writer lança `Can't output percentiles without 'binmode=true'.` se você esquecer. Um modelo de altura do dossel construído a partir do percentil 95 é muito menos sensível a retornos altos isolados do que um construído a partir de `max`:

```json
{
  "pipeline": [
    {"type": "readers.las", "filename": "normalized.laz"},
    {
      "type": "writers.gdal",
      "filename": "chm.tif",
      "dimension": "HeightAboveGround",
      "resolution": 1.0,
      "binmode": true,
      "output_type": "max,p50,p95",
      "allow_empty": true
    }
  ]
}
```

Os percentis são gravados depois das estatísticas padrão e recebem os nomes `p50`, `p95` e assim por diante. Eles não estão incluídos em `"all"`, devem ser inteiros de 0 a 100 e não são suportados no modo streaming.

### Atualizações baseadas em vizinhos com filters.radiusassign

O `filters.radiusassign` atualiza pontos de um domínio que têm pelo menos um vizinho de outro domínio dentro de um raio. Por padrão a busca é em 2D, e você pode limitar a janela vertical com `max2d_above` / `max2d_below`, ou mudar para 3D com `is3d`. Por exemplo, para marcar pontos de solo a menos de um metro de uma edificação:

```json
{
  "type": "filters.radiusassign",
  "src_domain": "Classification[2:2]",
  "reference_domain": "Classification[6:6]",
  "radius": 1.0,
  "max2d_above": 5.0,
  "update_expression": "UserData = 1"
}
```

`radius` deve ser maior que zero e `update_expression` não pode ser vazio; caso contrário, o estágio falha durante a inicialização. Observe que o exemplo na documentação oficial do estágio está sem vírgulas; o JSON acima é válido.

### Detecção de mudanças com filters.m3c2

O `filters.m3c2` é novo na 2.10. Ele implementa o algoritmo M3C2 (Lague et al., 2013) para medir distâncias 3D entre duas épocas da mesma cena. Ele precisa de três entradas, nesta ordem: a nuvem de referência, a nuvem comparada e um conjunto de pontos centrais (core points). Ele retorna apenas os pontos centrais, com sete novas dimensões (`m3c2_distance`, `m3c2_uncertainty`, `m3c2_significant`, `m3c2_std_dev1`, `m3c2_std_dev2`, `m3c2_count1`, `m3c2_count2`).

Primeiro, reduza o levantamento de referência a pontos centrais:

```json
{
  "pipeline": [
    "survey_2024.laz",
    {"type": "filters.voxelcenternearestneighbor", "cell": 2.0},
    "cores.laz"
  ]
}
```

Depois, rode o M3C2 a partir do Python com tags explícitas, para que a ordem das entradas não seja ambígua:

```python
m3c2_spec = json.dumps({
    "pipeline": [
        {"type": "readers.las", "filename": "survey_2024.laz", "tag": "before"},
        {"type": "readers.las", "filename": "survey_2025.laz", "tag": "after"},
        {"type": "readers.las", "filename": "cores.laz", "tag": "cores"},
        {
            "type": "filters.m3c2",
            "inputs": ["before", "after", "cores"],
            "normal_radius": 5.0,
            "cyl_radius": 2.0,
            "cyl_halflen": 5.0,
            "reg_error": 0.05,
        },
    ]
})

cores = run_pipeline(m3c2_spec)
if len(cores) > 0:
    significant = cores[cores["m3c2_significant"] == 1]
    distances = significant["m3c2_distance"]
    print(f"{len(significant)} of {len(cores)} core points changed significantly")
    if len(distances) > 0:
        print(f"Median significant change: {np.nanmedian(distances):.3f} m")
```

`reg_error` é o seu erro de corregistro. Ele alimenta o intervalo de confiança em `m3c2_uncertainty`, então defina-o com o resíduo da sua etapa de alinhamento (por exemplo, do `filters.icp`) em vez de deixá-lo em `0`. Se você gravar o resultado em LAS, adicione `"extra_dims": "all"` ao `writers.las` para que as sete novas dimensões sejam mantidas.

## Passo 4: Um teste de regressão para a atualização

Com linhas de base das duas versões, escreva um teste com pytest que compara as impressões digitais com uma tolerância e informa exatamente o que mudou. Pequenas diferenças de ponto flutuante são esperadas depois de qualquer atualização de biblioteca. O que você quer detectar é uma contagem de pontos diferente, um histograma de classes que mudou ou uma estatística que variou mais do que o ruído.

```python
BASELINE_FILE = pathlib.Path("baselines/pdal-2.9.0.json")
REL_TOL = 1e-6


def compare_fingerprints(old, new, rel_tol=REL_TOL):
    """Return a list of human-readable differences between two fingerprints."""
    problems = []
    if old["count"] != new["count"]:
        problems.append(f"count {old['count']} -> {new['count']}")
    if old["classes"] != new["classes"]:
        problems.append(f"classes {old['classes']} -> {new['classes']}")

    for dim, old_stats in old["dims"].items():
        new_stats = new["dims"].get(dim)
        if new_stats is None:
            problems.append(f"{dim} missing in new output")
            continue
        for key, old_value in old_stats.items():
            new_value = new_stats[key]
            scale = max(abs(old_value), 1.0)
            if abs(new_value - old_value) > rel_tol * scale:
                problems.append(f"{dim}.{key} {old_value} -> {new_value}")
    return problems


def test_pipelines_match_baseline():
    baseline = json.loads(BASELINE_FILE.read_text())
    failures = {}
    for name, old in baseline.items():
        spec = (PIPELINE_DIR / name).read_text()
        new = fingerprint(run_pipeline(spec))
        problems = compare_fingerprints(old, new)
        if problems:
            failures[name] = problems
    assert not failures, json.dumps(failures, indent=2)
```

Para usá-lo, coloque as funções auxiliares deste post e o teste em `test_pdal_upgrade.py`, ao lado da sua pasta `pipelines/`, e então rode:

```bash
conda activate pdal210
pytest -q test_pdal_upgrade.py
```

A primeira execução provavelmente vai falhar, e essa é a ideia. Cada falha indica um pipeline e uma métrica. Uma contagem `HeightAboveGround.negative` que caiu para zero significa que você precisa de `min_clamp`; uma mudança de contagem em um pipeline que termina com um filtro pode indicar o comportamento das views vazias; e um pipeline que falha durante a execução costuma ser uma expressão mais rigorosa. Corrija o pipeline ou, se o novo resultado estiver correto, capture uma nova linha de base com `capture(PIPELINE_DIR)` e faça commit dela com uma nota explicando por que os números mudaram.

Rodar esse teste no CI a cada atualização de dependência (por exemplo, em um job do GitHub Actions usando um pequeno tile de amostra) transforma atualizações futuras, como as versões de correção 2.10.x, em uma verificação de rotina.

## Conclusão

O PDAL 2.10 é uma versão sólida, e a maioria dos pipelines roda sem alterações. As mudanças que exigem atenção são fáceis de deixar passar porque não geram erros: filtros são ignorados em views vazias, então o código Python pode receber uma lista `arrays` vazia; o `filters.hag_dem` limita alturas negativas a aproximadamente zero, a menos que você defina `min_clamp`; e o parser de expressões agora rejeita texto sobrando no final que versões anteriores ignoravam. Várias dessas mudanças chegaram em versões de correção 2.9.x, então até uma atualização menor pode alterar seus resultados.

A forma mais segura de atualizar é tratar o processo como um experimento: instale a 2.10 em um ambiente separado, gere a impressão digital da saída de cada pipeline antes e depois, e deixe um teste de regressão dizer o que mudou. Quando seus pipelines passarem, vale a pena conhecer os novos estágios: rasters de percentil no `writers.gdal`, atualizações baseadas em vizinhos com `filters.radiusassign` e detecção de mudanças com M3C2 para levantamentos LiDAR com múltiplas épocas.

## Referências

- [Notas de lançamento do PDAL 2.10.0 (GitHub)](https://github.com/PDAL/PDAL/releases/tag/2.10.0)
- [PDAL 2.10.0 no NewReleases](https://newreleases.io/project/github/PDAL/PDAL/release/2.10.0)
- [Código-fonte do PDAL (GitHub)](https://github.com/PDAL/PDAL)
- [Bindings Python do PDAL (GitHub)](https://github.com/PDAL/python)
- [pdal no PyPI](https://pypi.org/project/pdal/)
- [Documentação do PDAL: referência de estágios](https://pdal.io/en/latest/stages/index.html)
- [Issue #4769: segfault em estágios seguintes quando o reader não retorna pontos](https://github.com/PDAL/PDAL/issues/4769)
- [Pull request #4774: proteger filtros contra views vazias](https://github.com/PDAL/PDAL/pull/4774)
