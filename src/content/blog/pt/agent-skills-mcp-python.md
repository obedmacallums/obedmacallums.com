---
author: Obed Macallums
pubDatetime: 2026-11-26T21:07:43Z
title: "Agent Skills encontram o MCP: expondo suas ferramentas Python como skills reutilizáveis"
featured: false
draft: false
tags:
  - mcp
  - agents
  - agent-skills
  - python
  - llm
  - fastapi
description: "Aprenda a empacotar procedimentos como Agent Skills (SKILL.md mais arquivos de apoio) e a servi-los via MCP a partir do Python, ao lado das ferramentas que eles descrevem. Aborda o formato SKILL.md, a convenção de recursos skill:// da extensão MCP Skills (SEP-2640), manifestos com digests e como skills e ferramentas MCP se complementam em um fluxo de trabalho de agentes."
translationOf: "agent-skills-mcp-python"
sourceHash: "b5723597a97f7f4e2fed6b32d539c6065aec412370bfdc5df29b5d83095654a6"
translatedAt: "2026-12-15T10:26:10.688Z"
---

Um servidor MCP pode dar **ferramentas** (tools) a um agente: funções que ele pode chamar, como "classifique este texto" ou "consulte este banco de dados". Uma ferramenta não diz ao agente _quando_ chamá-la, em que ordem ou o que fazer com o resultado. Esse conhecimento geralmente fica em um longo system prompt ou na cabeça de alguém. As **Agent Skills** preenchem essa lacuna. Uma skill é uma pasta de instruções, documentos de referência e scripts que o agente carrega apenas quando precisa deles. Agora que a extensão MCP Skills está finalizada, um servidor pode distribuir suas skills junto com suas ferramentas. Neste artigo, construímos um pequeno servidor MCP em Python que faz as duas coisas: expõe uma ferramenta de classificação de sentimento apoiada por um serviço FastAPI e serve uma skill `feedback-triage` que ensina o agente a usar essa ferramenta corretamente.

## Índice

## Ferramentas vs. skills: as duas metades de um agente

Os dois conceitos são fáceis de confundir, então aqui está a distinção que usaremos ao longo do post:

| Aspecto            | Ferramenta MCP                                  | Agent Skill                                                     |
| ------------------ | ----------------------------------------------- | --------------------------------------------------------------- |
| O que é            | Uma função chamável com um JSON schema          | Um diretório com um `SKILL.md` e arquivos opcionais             |
| Responde           | "O que eu posso fazer?"                         | "Como devo fazer esta tarefa, passo a passo?"                   |
| Executada por      | O servidor                                      | O modelo a lê e a segue (scripts podem ser executados)          |
| Custo de contexto  | Schema sempre carregado                         | Apenas nome + descrição, até a skill ser ativada                |
| Muda quando        | A API muda                                      | O procedimento, a política ou o conhecimento do domínio muda    |
| Exemplo            | `classify_sentiment(text)`                      | "Faça a triagem do feedback de clientes: classifique, agrupe, escale..." |

Uma regra prática útil: **coloque tudo o que é determinístico em uma ferramenta e tudo o que é procedimental em uma skill**. Calcular uma pontuação de sentimento, consultar um banco de dados ou chamar uma API são coisas de ferramentas. "Sempre classifique cada item antes de resumir", "escale qualquer item negativo que mencione cobrança" ou "formate o relatório como este modelo" são coisas de uma skill.

Até recentemente, o único lugar padrão para colocar esse texto procedimental era o campo `instructions` do servidor MCP. É uma única string com um limite prático de tamanho, e o agente recebe tudo de uma vez. As skills dão estrutura a esse texto e permitem que o agente o carregue em etapas.

## O formato das Agent Skills

Agent Skills é uma especificação aberta (originalmente da Anthropic, agora mantida sob a Agentic AI Foundation junto com o MCP). Uma skill é um diretório com pelo menos um arquivo:

```text
feedback-triage/
├── SKILL.md          # Required: metadata + instructions
├── references/       # Optional: documentation loaded on demand
│   └── RUBRIC.md
└── scripts/          # Optional: executable helpers
    └── summarize.py
```

O `SKILL.md` começa com um frontmatter YAML, seguido de instruções em Markdown. Apenas dois campos são obrigatórios:

- `name`: 1–64 caracteres, apenas letras minúsculas, dígitos e hifens, sem hifens no início, no fim ou consecutivos, e ele **deve corresponder ao nome do diretório**.
- `description`: 1–1024 caracteres, dizendo tanto o que a skill faz quanto quando usá-la.

Os campos opcionais incluem `license`, `compatibility`, um mapa `metadata` de string para string e o experimental `allowed-tools`.

A ideia principal é a **divulgação progressiva** (progressive disclosure). Um agente carrega skills em três etapas:

1. **Metadados** (cerca de 100 tokens): apenas `name` e `description` são carregados na inicialização, para cada skill.
2. **Instruções**: o corpo completo do `SKILL.md` é carregado quando a skill é ativada. A especificação recomenda mantê-lo abaixo de 500 linhas.
3. **Recursos**: os arquivos em `references/`, `scripts/` ou `assets/` são lidos apenas quando as instruções pedem.

Assim, você pode oferecer dezenas de skills a um agente e pagar aproximadamente uma frase de contexto por cada uma, até que uma delas seja realmente necessária.

## Como as skills trafegam via MCP

A extensão MCP Skills (`io.modelcontextprotocol/skills`, especificada na SEP-2640, agora **Final**) não inventa uma nova primitiva. Ela mapeia as skills sobre a primitiva existente de **Resources**:

- Cada arquivo em um diretório de skill é um recurso MCP, por convenção sob o esquema `skill://`: `skill://<skill-path>/<file-path>`.
- O ponto de entrada da skill é sempre `skill://<skill-path>/SKILL.md`, e o último segmento de `<skill-path>` deve ser igual ao `name` da skill. Um prefixo é permitido para organização, por exemplo `skill://acme/support/feedback-triage/SKILL.md`.
- O recurso `SKILL.md` deve usar `mimeType: text/markdown`, com o `name` e a `description` do recurso copiados do frontmatter.
- Referências relativas dentro de uma skill (`references/RUBRIC.md`) são resolvidas a partir da raiz da skill, exatamente como em um sistema de arquivos.

Além disso, um servidor que **declara** a extensão deve implementar dois métodos:

- `skills/list`: enumera as skills, cada uma com seu `frontmatter` literal e um manifesto `resources` completo de entradas `{uri, digest, size}` (digests SHA-256).
- `skills/get`: retorna a mesma entrada para uma única URI de skill, incluindo skills que não são listadas.

Há também um método opcional `resources/directory/read`, condicionado a uma flag de capacidade `directoryRead`. A declaração fica assim:

```json
{
  "capabilities": {
    "resources": {},
    "extensions": {
      "io.modelcontextprotocol/skills": {
        "directoryRead": false
      }
    }
  }
}
```

Dois detalhes da especificação importam para quem escreve servidores:

1. **A base é o simples `resources/read`.** Os hosts devem ser capazes de carregar uma skill tendo apenas sua URI, por exemplo uma URI que o servidor menciona em suas `instructions`. Um servidor que apenas serve recursos `skill://` já é útil para qualquer host que consiga ler recursos.
2. **Ler não é ativar.** Um `resources/read` de um `SKILL.md` apenas retorna bytes. O host decide quando uma skill se torna ativa. Ele verifica os digests e o frontmatter e pede a aprovação do usuário quando necessário. O conteúdo da skill é tratado como entrada não confiável.

No restante do post, construiremos essa base com o SDK Python estável e depois calcularemos o manifesto exato que `skills/list` retorna, de modo que migrar para a extensão completa seja um passo pequeno.

## Configuração do projeto

Vamos reutilizar a API de sentimento de [Serving ML Models in Production with FastAPI + ONNX](/posts/serving-ml-models-fastapi-onnx/). Qualquer serviço HTTP funciona, mas um modelo real torna o exemplo concreto. Inicie-a na porta 8001 para que não entre em conflito com o servidor MCP:

```bash
uvicorn main:app --host 127.0.0.1 --port 8001
```

O projeto MCP fica em uma pasta separada:

```text
feedback-mcp/
├── server.py
├── skills_loader.py
└── skills/
    └── feedback-triage/
        ├── SKILL.md
        ├── references/
        │   └── RUBRIC.md
        └── scripts/
            └── summarize.py
```

Instale o SDK Python oficial do MCP (v2), o `httpx` para chamar a API e o PyYAML para fazer o parsing do frontmatter:

```bash
pip install "mcp>=2.3" httpx pyyaml
```

## Passo 1: a ferramenta

A ferramenta é propositalmente enxuta. Ela encaminha o texto para o serviço FastAPI e retorna o resultado:

```python
# server.py (part 1)
import os

import httpx
from mcp.server import MCPServer

SENTIMENT_API = os.environ.get("SENTIMENT_API", "http://127.0.0.1:8001/predict")

mcp = MCPServer(
    "feedback",
    instructions=(
        "Tools for analyzing customer feedback. Before triaging a batch of "
        "feedback, read the skill at skill://feedback-triage/SKILL.md."
    ),
)


@mcp.tool()
async def classify_sentiment(text: str) -> dict:
    """Classify the sentiment of one piece of text.

    Returns a dict with 'label' (POSITIVE or NEGATIVE) and 'score' (0-1).
    """
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post(SENTIMENT_API, json={"text": text})
        response.raise_for_status()
        return response.json()
```

A string `instructions` aponta para a URI da skill. Esse é o caminho de descoberta "ponteiro a partir das instruções do servidor" descrito na especificação. Ele funciona com qualquer host que consiga ler recursos, mesmo um que ainda não implemente `skills/list`. Observe também que a docstring da ferramenta não diz nada sobre _quando_ usá-la ou o que fazer com pontuações de baixa confiança. Isso pertence à skill.

## Passo 2: escrevendo a skill

O `SKILL.md` contém o procedimento. Seu frontmatter é o que todo agente vê de antemão, então a descrição precisa dizer claramente quando a skill se aplica:

```markdown
---
name: feedback-triage
description: Triage a batch of customer feedback into positive, negative and needs-review groups, and escalate urgent negative items. Use when the user shares reviews, support tickets, survey answers or app store comments and asks for a summary or prioritization.
license: MIT
metadata:
  version: "1.0"
---

# Feedback triage

Follow these steps in order.

1. Call the `classify_sentiment` tool once per feedback item. Never guess
   the sentiment yourself.
2. Group results with the thresholds in [the rubric](references/RUBRIC.md):
   - `score >= 0.85`: trust the label.
   - `score < 0.85`: put the item in **needs review**, whatever the label.
3. Read the escalation rules in the rubric and flag every negative item
   that matches one of them as **urgent**.
4. If there are more than 20 items, save the results as JSON lines
   (`{"text", "label", "score"}`) and run `scripts/summarize.py` on that
   file to get the counts, instead of counting by hand.
5. Reply with:
   - a one-line overall summary with counts per group;
   - the urgent items first, each quoted verbatim;
   - at most three themes you noticed in the negative items.

Do not paraphrase urgent items: quote them exactly.
```

A rubrica é um arquivo separado. O agente a lê apenas no passo 2, e as regras de negócio podem mudar sem mexer nas instruções principais:

```markdown
# Triage rubric

## Confidence thresholds

| Score      | Treatment              |
| ---------- | ---------------------- |
| >= 0.85    | Accept the model label |
| below 0.85 | Needs human review     |

## Escalation rules

A NEGATIVE item is **urgent** if it mentions any of:

- billing, charges, refunds or double payments;
- data loss, deleted work or security concerns;
- legal action or regulatory complaints.
```

O script auxiliar é Python simples e sem dependências, então roda em qualquer lugar:

```python
# skills/feedback-triage/scripts/summarize.py
"""Summarize classified feedback stored as JSON lines.

Usage: python summarize.py results.jsonl
"""
import json
import sys
from collections import Counter

THRESHOLD = 0.85


def main(path: str) -> None:
    groups: Counter[str] = Counter()
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            item = json.loads(line)
            if item["score"] < THRESHOLD:
                groups["needs_review"] += 1
            else:
                groups[item["label"].lower()] += 1
    print(json.dumps(dict(groups), indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python summarize.py results.jsonl")
    main(sys.argv[1])
```

Se um host vai de fato _executar_ um script servido via MCP é uma decisão do host. A especificação exige aprovação explícita do usuário, por skill, para a execução de código no lado do host. É por isso que o passo 4 é uma conveniência para lotes grandes e não o núcleo do procedimento.

## Passo 3: carregando e validando skills

Em seguida, precisamos de um carregador. Ele lê um diretório de skill, verifica as regras de nomenclatura das Agent Skills e os limites de tamanho da extensão, e lista os arquivos a servir. Mantê-lo em um módulo próprio significa que podemos usá-lo a partir do servidor e da CI:

```python
# skills_loader.py
import hashlib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

import yaml

NAME_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
MAX_FILES = 512                  # per-skill limit from the Skills extension
MAX_TOTAL_BYTES = 16 * 1024 * 1024  # 16 MiB per skill

MIME_TYPES = {
    ".md": "text/markdown",
    ".py": "text/x-python",
    ".json": "application/json",
    ".txt": "text/plain",
}


@dataclass
class SkillFile:
    uri: str
    path: Path
    relative: str
    mime_type: str


@dataclass
class Skill:
    skill_path: str
    frontmatter: dict
    files: list[SkillFile]

    @property
    def uri(self) -> str:
        return f"skill://{self.skill_path}/SKILL.md"


def parse_frontmatter(skill_md: Path) -> dict:
    text = skill_md.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        raise ValueError(f"{skill_md} must start with YAML frontmatter")
    _, raw, _ = text.split("---\n", 2)
    return yaml.safe_load(raw)


def load_skill(skill_dir: Path, prefix: str = "") -> Skill:
    meta = parse_frontmatter(skill_dir / "SKILL.md")
    name, description = meta.get("name", ""), meta.get("description", "")

    if not (1 <= len(name) <= 64 and NAME_RE.match(name)):
        raise ValueError(f"invalid skill name: {name!r}")
    if name != skill_dir.name:
        raise ValueError(f"name {name!r} must match directory {skill_dir.name!r}")
    if not (1 <= len(description) <= 1024):
        raise ValueError(f"{name}: description must be 1-1024 characters")

    skill_path = f"{prefix}/{name}" if prefix else name
    files = []
    for path in sorted(skill_dir.rglob("*")):
        if not path.is_file() or "__pycache__" in path.parts:
            continue
        relative = path.relative_to(skill_dir).as_posix()
        files.append(
            SkillFile(
                uri=f"skill://{skill_path}/{relative}",
                path=path,
                relative=relative,
                mime_type=MIME_TYPES.get(path.suffix, "text/plain"),
            )
        )

    total = sum(f.path.stat().st_size for f in files)
    if len(files) > MAX_FILES or total > MAX_TOTAL_BYTES:
        raise ValueError(f"{name}: exceeds 512 files or 16 MiB")

    return Skill(skill_path=skill_path, frontmatter=meta, files=files)


def skill_entry(skill: Skill) -> dict:
    """Build the entry that skills/list and skills/get return for this skill."""
    resources = []
    for f in skill.files:
        data = f.path.read_bytes()
        resources.append(
            {
                "uri": f.uri,
                "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
                "size": len(data),
            }
        )
    return {"uri": skill.uri, "frontmatter": skill.frontmatter, "resources": resources}


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "skills")
    entries = [skill_entry(load_skill(d)) for d in sorted(root.iterdir()) if d.is_dir()]
    print(json.dumps({"skills": entries}, indent=2, default=str))
```

`skill_entry()` constrói exatamente o formato que a especificação define para `skills/list`: a URI do `SKILL.md`, o frontmatter copiado literalmente e um manifesto **completo** em que cada arquivo aparece uma vez com um digest `sha256:` calculado sobre seus bytes brutos e seu tamanho em bytes. Os digests são o que permite a um host fazer cache dos arquivos e vincular a aprovação de um usuário a uma versão específica da skill. Se qualquer arquivo mudar, o manifesto muda e a aprovação precisa ser dada novamente.

Execute-o como um passo de validação localmente ou na CI (veja [CI/CD with GitHub Actions](/posts/github-actions-cicd/) para integrar um passo como este a um pipeline):

```bash
python skills_loader.py skills
```

A saída fica assim (digests abreviados; os tamanhos dependem dos seus arquivos):

```json
{
  "skills": [
    {
      "uri": "skill://feedback-triage/SKILL.md",
      "frontmatter": {
        "name": "feedback-triage",
        "description": "Triage a batch of customer feedback into ...",
        "license": "MIT",
        "metadata": { "version": "1.0" }
      },
      "resources": [
        {
          "uri": "skill://feedback-triage/SKILL.md",
          "digest": "sha256:...",
          "size": 1184
        },
        {
          "uri": "skill://feedback-triage/references/RUBRIC.md",
          "digest": "sha256:...",
          "size": 412
        },
        {
          "uri": "skill://feedback-triage/scripts/summarize.py",
          "digest": "sha256:...",
          "size": 803
        }
      ]
    }
  ]
}
```

Uma skill malformada (nome errado, descrição ausente, pasta grande demais) agora quebra o build em vez de confundir um agente em produção.

## Passo 4: servindo a skill como recursos MCP

Com o carregador pronto, registrar cada arquivo como um recurso leva poucas linhas. Usamos o decorador `@mcp.resource` do SDK com `name`, `description` e `mime_type` explícitos, e registramos um recurso estático por arquivo:

```python
# server.py (part 2)
from pathlib import Path

from skills_loader import Skill, SkillFile, load_skill

SKILLS_DIR = Path(__file__).parent / "skills"


def register_file(skill: Skill, file: SkillFile) -> None:
    is_entry = file.relative == "SKILL.md"

    @mcp.resource(
        file.uri,
        name=skill.frontmatter["name"] if is_entry else file.relative,
        description=skill.frontmatter["description"] if is_entry else None,
        mime_type=file.mime_type,
    )
    def read_file() -> str:
        return file.path.read_text(encoding="utf-8")


def register_skills(root: Path) -> list[Skill]:
    skills = [load_skill(d) for d in sorted(root.iterdir()) if d.is_dir()]
    for skill in skills:
        for file in skill.files:
            register_file(skill, file)
    return skills


register_skills(SKILLS_DIR)

if __name__ == "__main__":
    mcp.run(transport="streamable-http", host="127.0.0.1", port=8000)
```

Algumas decisões de design merecem explicação:

- **Recursos estáticos, não um URI template.** Um template como `skill://{name}/{path}` precisaria corresponder a caminhos com vários segmentos, e o SDK v2 é mais rigoroso quanto à correspondência de templates e à segurança de caminhos. Registrar cada arquivo explicitamente também significa que o servidor só pode servir arquivos que estão no manifesto, que é a mesma regra que os hosts aplicam do lado deles.
- **O arquivo é lido a cada requisição.** Se você editar a rubrica, o próximo `resources/read` retorna o novo conteúdo. Em produção, inclua as skills na imagem do contêiner (veja [Understanding Docker Basics](/posts/docker-basics/)) para que os bytes servidos correspondam a uma versão publicada.
- **Os metadados vêm do frontmatter.** A extensão diz que o `name` e a `description` do recurso `SKILL.md` devem vir do frontmatter. É por isso que o carregador faz o parsing uma vez e o reutiliza.

Inicie o servidor:

```bash
python server.py
```

## Passo 5: testando com um cliente

O `Client` do SDK pode se conectar ao endpoint Streamable HTTP. O script abaixo faz manualmente o que um host de agente faz: descobre a skill, lê o `SKILL.md`, segue sua referência relativa até a rubrica e chama a ferramenta:

```python
# try_client.py
import asyncio

from mcp import Client

FEEDBACK = [
    "Love the new dashboard, it's so much faster.",
    "I was charged twice this month and nobody answers my emails.",
    "It's fine I guess.",
]


async def main() -> None:
    async with Client("http://127.0.0.1:8000/mcp") as client:
        listing = await client.list_resources()
        for resource in listing.resources:
            print(resource.uri, "-", resource.name)

        skill = await client.read_resource("skill://feedback-triage/SKILL.md")
        print(skill.contents[0].text[:300], "...")

        # Relative references resolve against the skill root
        rubric = await client.read_resource(
            "skill://feedback-triage/references/RUBRIC.md"
        )
        print(rubric.contents[0].text)

        for text in FEEDBACK:
            result = await client.call_tool("classify_sentiment", {"text": text})
            print(result.structured_content, "<-", text)


asyncio.run(main())
```

```text
skill://feedback-triage/SKILL.md - feedback-triage
skill://feedback-triage/references/RUBRIC.md - references/RUBRIC.md
skill://feedback-triage/scripts/summarize.py - scripts/summarize.py
---
name: feedback-triage
...
```

Em um agente real, é o modelo que conduz essas chamadas. Na inicialização, ele vê as instruções do servidor e o nome e a descrição da skill. Quando o usuário cola um lote de avaliações, a descrição corresponde e o host carrega o `SKILL.md`. O modelo então chama `classify_sentiment` uma vez por item, lê o `RUBRIC.md` quando chega ao passo 2 e retorna um relatório no formato que a skill pede. A ferramenta nunca é mal utilizada, e a política de escalonamento é aplicada da mesma forma todas as vezes, porque está escrita em um único lugar versionado.

## Migrando para a extensão Skills completa

O que construímos é a base que a especificação exige que todo host suporte: skills legíveis por URI e anunciadas por meio de `instructions`. Um servidor que adota totalmente a extensão acrescenta três coisas:

1. Declara `io.modelcontextprotocol/skills` em suas capacidades, ao lado de `resources`.
2. Responde a `skills/list` com entradas como as que `skill_entry()` constrói, mais os campos de cache da lista `ttlMs` e `cacheScope` na versão de protocolo `2026-07-28` e posteriores.
3. Responde a `skills/get` para qualquer URI de skill que serve e retorna `-32602` (Invalid params) para as desconhecidas.

Todos os SDKs oficiais precisavam de uma implementação de referência antes que a SEP pudesse ser aceita. A implementação em Python foi incorporada ao branch principal do SDK em outubro de 2026, depois da versão 2.3.0, e se conecta ao parâmetro `extensions=` do `MCPServer`. Sua API ainda pode mudar antes de chegar a uma versão estável, então confira as notas de versão do SDK antes de depender dela. A pasta da skill e a lógica do manifesto acima continuam iguais de qualquer forma. O helper do SDK assume a declaração e os dois métodos.

Do lado do host, o Microsoft Agent Framework para Python, o Claude Code e outros clientes já carregam skills do sistema de arquivos nas mesmas três etapas. O suporte a skills servidas via MCP está listado na matriz de suporte de clientes MCP.

## Diretrizes de design

Algumas lições que valem qualquer que seja a versão do SDK que você usa:

- **Escreva a descrição pensando no roteamento.** O agente decide se carrega uma skill apenas pelo nome e pela descrição. Nomeie a tarefa, as entradas e as frases-gatilho ("reviews, support tickets, survey answers").
- **Mantenha o `SKILL.md` curto e empurre os detalhes para baixo.** Procedimentos vão no `SKILL.md`; tabelas, políticas e exemplos longos vão em `references/`. O agente só paga por um arquivo de referência quando o lê.
- **Faça ferramentas simples e skills opinativas.** `classify_sentiment` não sabe nada sobre limiares ou escalonamento, então outra skill (por exemplo, "relatório semanal de NPS") pode reutilizá-la com regras diferentes.
- **Versione as skills junto com o servidor.** Distribuir ambos a partir do mesmo repositório resolve o problema de "distribuição fragmentada" que motivou a extensão: quem instala o servidor recebe as instruções correspondentes.
- **Presuma que as skills não são confiáveis do lado do host.** Como autor de servidor, não conte com `allowed-tools` nem com scripts sendo executados automaticamente. Os hosts devem perguntar ao usuário antes de conceder isso, e alguns hosts não carregam skills cujos recursos são `"dynamic"` (sem digests). Arquivos estáticos com digests estáveis são a opção mais portátil.

## Conclusão

Ferramentas MCP e Agent Skills resolvem dois problemas diferentes. As ferramentas dão capacidades a um agente. As skills dão a ele o procedimento para usá-las, carregado em etapas para que a janela de contexto continue pequena. Com a extensão MCP Skills, ambas podem vir do mesmo servidor, versionadas juntas. Neste post, escrevemos uma skill `feedback-triage` com uma rubrica e um script auxiliar, a validamos contra as regras de nomenclatura das Agent Skills e os limites da extensão, construímos o manifesto exato de `skills/list` com digests SHA-256 e servimos cada arquivo como um recurso `skill://` ao lado de uma ferramenta apoiada por FastAPI usando o SDK Python estável.

A partir daqui, os próximos passos naturais são migrar para a extensão de skills nativa do SDK assim que ela chegar a uma versão estável, adicionar mais skills que reutilizem as mesmas ferramentas e testar suas skills executando um agente contra um conjunto fixo de entradas, como você faria com qualquer outra parte de uma API.

## Referências

- [Agent Skills Specification](https://agentskills.io/specification)
- [SEP-2640: Skills Extension](https://modelcontextprotocol.io/seps/2640-skills-extension.md)
- [MCP Skills Extension Overview](https://modelcontextprotocol.io/extensions/skills/overview)
- [ext-skills repository](https://github.com/modelcontextprotocol/ext-skills)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [Python SDK skills extension PR #3485](https://github.com/modelcontextprotocol/python-sdk/pull/3485)
- [Agent Skills for Python is now released (Microsoft Agent Framework)](https://devblogs.microsoft.com/agent-framework/agent-skills-for-python-is-now-released/)
- [Scaling AI agents with open standards: MCP and the AAIF (Google Open Source Blog)](https://opensource.googleblog.com/2026/11/scaling-ai-agents-open-standards-mcp-aaif.html)
