---
author: Obed Macallums
pubDatetime: 2026-11-26T21:07:43Z
title: "Agent Skills y MCP: cómo exponer tus herramientas de Python como skills reutilizables"
featured: false
draft: false
tags:
  - mcp
  - agents
  - agent-skills
  - python
  - llm
  - fastapi
description: "Aprende a empaquetar procedimientos como Agent Skills (SKILL.md más archivos de apoyo) y a servirlos por MCP desde Python junto a las herramientas que describen. Cubre el formato SKILL.md, la convención de recursos skill:// de la extensión MCP Skills (SEP-2640), los manifiestos con digests y cómo se complementan las skills y las herramientas MCP en el flujo de trabajo de un agente."
translationOf: "agent-skills-mcp-python"
sourceHash: "b5723597a97f7f4e2fed6b32d539c6065aec412370bfdc5df29b5d83095654a6"
translatedAt: "2026-12-14T23:10:44.131Z"
---

Un servidor MCP puede darle **herramientas** a un agente: funciones que puede llamar, como "clasifica este texto" o "consulta esta base de datos". Una herramienta no le dice al agente _cuándo_ llamarla, en qué orden ni qué hacer con el resultado. Ese conocimiento suele vivir en un prompt de sistema larguísimo o en la cabeza de alguien. Las **Agent Skills** llenan ese hueco. Una skill es una carpeta con instrucciones, documentos de referencia y scripts que el agente carga solo cuando los necesita. Ahora que la extensión MCP Skills es definitiva, un servidor puede distribuir sus skills junto a sus herramientas. En este artículo construimos un pequeño servidor MCP en Python que hace ambas cosas: expone una herramienta de clasificación de sentimiento respaldada por un servicio FastAPI y sirve una skill `feedback-triage` que le enseña al agente a usar esa herramienta correctamente.

## Tabla de contenidos

## Herramientas vs. skills: las dos mitades de un agente

Es fácil confundir ambos conceptos, así que esta es la distinción que usaremos a lo largo del artículo:

| Aspecto              | Herramienta MCP                                 | Agent Skill                                                     |
| -------------------- | ----------------------------------------------- | --------------------------------------------------------------- |
| Qué es               | Una función invocable con un esquema JSON       | Un directorio con un `SKILL.md` y archivos opcionales           |
| Responde             | "¿Qué puedo hacer?"                             | "¿Cómo debo hacer esta tarea, paso a paso?"                     |
| Quién la ejecuta     | El servidor                                     | El modelo la lee y la sigue (pueden ejecutarse scripts)         |
| Costo de contexto    | El esquema siempre está cargado                 | Solo nombre + descripción, hasta que se activa la skill         |
| Cambia cuando        | Cambia la API                                   | Cambia el procedimiento, la política o el conocimiento del dominio |
| Ejemplo              | `classify_sentiment(text)`                      | "Clasifica el feedback de clientes: clasifica, agrupa, escala..." |

Una regla práctica útil: **pon todo lo determinista en una herramienta y todo lo procedimental en una skill**. Calcular una puntuación de sentimiento, consultar una base de datos o llamar a una API corresponde a las herramientas. "Clasifica siempre cada elemento antes de resumir", "escala todo lo negativo que mencione la facturación" o "da formato al informe como en esta plantilla" corresponde a una skill.

Hasta hace poco, el único lugar estándar para poner ese texto procedimental era el campo `instructions` del servidor MCP. Es una sola cadena con un límite de tamaño práctico, y el agente la recibe completa de una vez. Las skills le dan estructura a ese texto y permiten que el agente lo cargue por etapas.

## El formato de Agent Skills

Agent Skills es una especificación abierta (originalmente de Anthropic, ahora mantenida bajo la Agentic AI Foundation junto con MCP). Una skill es un directorio con al menos un archivo:

```text
feedback-triage/
├── SKILL.md          # Obligatorio: metadatos + instrucciones
├── references/       # Opcional: documentación que se carga bajo demanda
│   └── RUBRIC.md
└── scripts/          # Opcional: utilidades ejecutables
    └── summarize.py
```

`SKILL.md` empieza con frontmatter YAML, seguido de instrucciones en Markdown. Solo dos campos son obligatorios:

- `name`: de 1 a 64 caracteres, solo letras minúsculas, dígitos y guiones, sin guiones al inicio, al final ni consecutivos, y **debe coincidir con el nombre del directorio**.
- `description`: de 1 a 1024 caracteres, que indique tanto lo que hace la skill como cuándo usarla.

Entre los campos opcionales están `license`, `compatibility`, un mapa `metadata` de cadena a cadena y el experimental `allowed-tools`.

La idea clave es la **divulgación progresiva** (progressive disclosure). Un agente carga las skills en tres etapas:

1. **Metadatos** (unos 100 tokens): al inicio solo se cargan `name` y `description`, para cada skill.
2. **Instrucciones**: el cuerpo completo de `SKILL.md` se carga cuando se activa la skill. La especificación recomienda mantenerlo por debajo de 500 líneas.
3. **Recursos**: los archivos de `references/`, `scripts/` o `assets/` se leen solo cuando las instrucciones lo piden.

Así puedes ofrecerle decenas de skills a un agente y pagar aproximadamente una oración de contexto por cada una, hasta que alguna de ellas realmente se necesite.

## Cómo viajan las skills por MCP

La extensión MCP Skills (`io.modelcontextprotocol/skills`, especificada en SEP-2640, ahora en estado **Final**) no inventa una primitiva nueva. Mapea las skills sobre la primitiva existente de **Resources**:

- Cada archivo de un directorio de skill es un recurso MCP, por convención bajo el esquema `skill://`: `skill://<skill-path>/<file-path>`.
- El punto de entrada de la skill es siempre `skill://<skill-path>/SKILL.md`, y el último segmento de `<skill-path>` debe ser igual al `name` de la skill. Se permite un prefijo para organizar, por ejemplo `skill://acme/support/feedback-triage/SKILL.md`.
- El recurso `SKILL.md` debe usar `mimeType: text/markdown`, con el `name` y la `description` del recurso copiados del frontmatter.
- Las referencias relativas dentro de una skill (`references/RUBRIC.md`) se resuelven respecto de la raíz de la skill, exactamente como en un sistema de archivos.

Además, un servidor que **declara** la extensión debe implementar dos métodos:

- `skills/list`: enumera las skills, cada una con su `frontmatter` literal y un manifiesto `resources` completo de entradas `{uri, digest, size}` (digests SHA-256).
- `skills/get`: devuelve la misma entrada para la URI de una sola skill, incluidas las skills que no aparecen en la lista.

También existe un método opcional `resources/directory/read`, condicionado a un indicador de capacidad `directoryRead`. La declaración se ve así:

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

Dos detalles de la especificación importan a quienes escriben servidores:

1. **La base es un simple `resources/read`.** Los hosts deben poder cargar una skill teniendo solo su URI, por ejemplo una URI que el servidor menciona en sus `instructions`. Un servidor que solo sirve recursos `skill://` ya es útil para cualquier host capaz de leer recursos.
2. **Leer no es activar.** Un `resources/read` de un `SKILL.md` solo devuelve bytes. El host decide cuándo una skill se vuelve activa. Verifica los digests y el frontmatter y le pide aprobación al usuario cuando hace falta. El contenido de las skills se trata como entrada no confiable.

En el resto del artículo construiremos esa base con el SDK estable de Python y luego calcularemos el manifiesto exacto que devuelve `skills/list`, de modo que pasar a la extensión completa sea un paso pequeño.

## Configuración del proyecto

Reutilizaremos la API de sentimiento de [Serving ML Models in Production with FastAPI + ONNX](/posts/serving-ml-models-fastapi-onnx/). Cualquier servicio HTTP sirve, pero un modelo real hace que el ejemplo sea concreto. Inícialo en el puerto 8001 para que no choque con el servidor MCP:

```bash
uvicorn main:app --host 127.0.0.1 --port 8001
```

El proyecto MCP es una carpeta aparte:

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

Instala el SDK oficial de MCP para Python (v2), `httpx` para llamar a la API y PyYAML para analizar el frontmatter:

```bash
pip install "mcp>=2.3" httpx pyyaml
```

## Paso 1: la herramienta

La herramienta es deliberadamente mínima. Reenvía el texto al servicio FastAPI y devuelve el resultado:

```python
# server.py (parte 1)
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
    """Clasifica el sentimiento de un fragmento de texto.

    Devuelve un dict con 'label' (POSITIVE o NEGATIVE) y 'score' (0-1).
    """
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post(SENTIMENT_API, json={"text": text})
        response.raise_for_status()
        return response.json()
```

La cadena `instructions` apunta a la URI de la skill. Esta es la vía de descubrimiento "puntero desde las instrucciones del servidor" que describe la especificación. Funciona con cualquier host capaz de leer recursos, incluso uno que todavía no implementa `skills/list`. Observa también que el docstring de la herramienta no dice nada sobre _cuándo_ usarla ni qué hacer con puntuaciones de baja confianza. Eso le corresponde a la skill.

## Paso 2: escribir la skill

`SKILL.md` contiene el procedimiento. Su frontmatter es lo que todo agente ve de entrada, así que la descripción tiene que decir claramente cuándo aplica la skill:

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

La rúbrica es un archivo aparte. El agente la lee solo en el paso 2, y las reglas de negocio pueden cambiar sin tocar las instrucciones principales:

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

El script auxiliar es Python simple y sin dependencias, así que se ejecuta en cualquier lugar:

```python
# skills/feedback-triage/scripts/summarize.py
"""Resume el feedback clasificado guardado como líneas JSON.

Uso: python summarize.py results.jsonl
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

Que un host realmente _ejecute_ un script servido por MCP depende del host. La especificación exige una aprobación explícita del usuario por cada skill para ejecutar código del lado del host. Por eso el paso 4 es una comodidad para lotes grandes y no el núcleo del procedimiento.

## Paso 3: cargar y validar las skills

Ahora necesitamos un cargador. Lee un directorio de skill, comprueba las reglas de nombres de Agent Skills y los límites de tamaño de la extensión, y lista los archivos que se van a servir. Tenerlo en su propio módulo nos permite usarlo desde el servidor y desde CI:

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
MAX_FILES = 512                  # límite por skill de la extensión Skills
MAX_TOTAL_BYTES = 16 * 1024 * 1024  # 16 MiB por skill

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
    """Construye la entrada que skills/list y skills/get devuelven para esta skill."""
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

`skill_entry()` construye exactamente la forma que la especificación define para `skills/list`: la URI de `SKILL.md`, el frontmatter copiado literalmente y un manifiesto **completo** en el que cada archivo aparece una sola vez con un digest `sha256:` calculado sobre sus bytes sin procesar y su tamaño en bytes. Los digests son lo que permite que un host almacene los archivos en caché y vincule la aprobación de un usuario a una versión específica de la skill. Si cualquier archivo cambia, el manifiesto cambia y la aprobación tiene que darse de nuevo.

Ejecútalo como paso de validación en local o en CI (consulta [CI/CD with GitHub Actions](/posts/github-actions-cicd/) para integrar un paso así en un pipeline):

```bash
python skills_loader.py skills
```

La salida se ve así (digests abreviados; los tamaños dependen de tus archivos):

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

Una skill mal formada (nombre incorrecto, descripción faltante, carpeta demasiado grande) ahora hace fallar el build en lugar de confundir a un agente en producción.

## Paso 4: servir la skill como recursos MCP

Con el cargador listo, registrar cada archivo como recurso toma unas pocas líneas. Usamos el decorador `@mcp.resource` del SDK con `name`, `description` y `mime_type` explícitos, y registramos un recurso estático por archivo:

```python
# server.py (parte 2)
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

Vale la pena explicar algunas decisiones de diseño:

- **Recursos estáticos, no una plantilla de URI.** Una plantilla como `skill://{name}/{path}` tendría que coincidir con rutas de varios segmentos, y el SDK v2 es más estricto con la coincidencia de plantillas y la seguridad de rutas. Registrar cada archivo explícitamente también significa que el servidor solo puede servir archivos que están en el manifiesto, que es la misma regla que los hosts aplican de su lado.
- **El archivo se lee en cada solicitud.** Si editas la rúbrica, el siguiente `resources/read` devuelve el contenido nuevo. En producción, incluye las skills en la imagen del contenedor (consulta [Understanding Docker Basics](/posts/docker-basics/)) para que los bytes servidos correspondan a una versión publicada.
- **Los metadatos vienen del frontmatter.** La extensión indica que el `name` y la `description` del recurso `SKILL.md` deben provenir del frontmatter. Por eso el cargador lo analiza una vez y lo reutiliza.

Inicia el servidor:

```bash
python server.py
```

## Paso 5: probarlo con un cliente

El `Client` del SDK puede conectarse al endpoint Streamable HTTP. El siguiente script hace a mano lo que hace un host de agentes: descubre la skill, lee `SKILL.md`, sigue su referencia relativa a la rúbrica y llama a la herramienta:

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

        # Las referencias relativas se resuelven respecto de la raíz de la skill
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

En un agente real, el modelo dirige estas llamadas. Al inicio ve las instrucciones del servidor y el nombre y la descripción de la skill. Cuando el usuario pega un lote de reseñas, la descripción coincide y el host carga `SKILL.md`. Luego el modelo llama a `classify_sentiment` una vez por elemento, lee `RUBRIC.md` cuando llega al paso 2 y devuelve un informe con el formato que pide la skill. La herramienta nunca se usa mal y la política de escalamiento se aplica igual cada vez, porque está escrita en un único lugar versionado.

## Cómo pasar a la extensión Skills completa

Lo que construimos es la base que la especificación exige que todo host soporte: skills legibles por URI y anunciadas mediante `instructions`. Un servidor que adopta la extensión por completo agrega tres cosas:

1. Declara `io.modelcontextprotocol/skills` en sus capacidades, junto a `resources`.
2. Responde a `skills/list` con entradas como las que construye `skill_entry()`, más los campos de caché de la lista `ttlMs` y `cacheScope` en la versión de protocolo `2026-07-28` y posteriores.
3. Responde a `skills/get` para cualquier URI de skill que sirva, y devuelve `-32602` (Invalid params) para las desconocidas.

Cada SDK oficial necesitaba una implementación de referencia antes de que la SEP pudiera aceptarse. La implementación de Python se fusionó en la rama principal del SDK en octubre de 2026, después del release 2.3.0, y se conecta mediante el parámetro `extensions=` de `MCPServer`. Su API todavía podría cambiar antes de salir en un release estable, así que revisa las notas de versión del SDK antes de depender de ella. La carpeta de la skill y la lógica del manifiesto de arriba siguen igual en cualquier caso. El helper del SDK se encarga de la declaración y de los dos métodos.

Del lado del host, Microsoft Agent Framework para Python, Claude Code y otros clientes ya cargan skills del sistema de archivos en las mismas tres etapas. El soporte para skills servidas por MCP aparece en la matriz de soporte de clientes de MCP.

## Pautas de diseño

Algunas lecciones que aplican sin importar la versión del SDK que uses:

- **Escribe la descripción pensando en el enrutamiento.** El agente decide si carga una skill solo a partir de su nombre y descripción. Nombra la tarea, las entradas y las frases que la activan ("reviews, support tickets, survey answers").
- **Mantén `SKILL.md` breve y empuja los detalles hacia abajo.** Los procedimientos van en `SKILL.md`; las tablas, políticas y ejemplos largos van en `references/`. El agente paga por un archivo de referencia solo cuando lo lee.
- **Haz herramientas aburridas y skills con opinión.** `classify_sentiment` no sabe nada de umbrales ni de escalamiento, así que otra skill (por ejemplo, "informe semanal de NPS") puede reutilizarla con reglas distintas.
- **Versiona las skills junto con el servidor.** Distribuir ambos desde el mismo repositorio resuelve el problema de la "distribución fragmentada" que motivó la extensión: quien instala el servidor obtiene las instrucciones correspondientes.
- **Asume que las skills no son confiables del lado del host.** Como autor de un servidor, no dependas de `allowed-tools` ni de que los scripts se ejecuten automáticamente. Los hosts deben preguntarle al usuario antes de concederlos, y algunos hosts no cargan skills cuyos recursos son `"dynamic"` (sin digests). Los archivos estáticos con digests estables son la opción más portable.

## Conclusión

Las herramientas MCP y las Agent Skills resuelven dos problemas distintos. Las herramientas le dan capacidades a un agente. Las skills le dan el procedimiento para usarlas, cargado por etapas para que la ventana de contexto se mantenga pequeña. Con la extensión MCP Skills, ambas pueden venir del mismo servidor, versionadas juntas. En este artículo escribimos una skill `feedback-triage` con una rúbrica y un script auxiliar, la validamos contra las reglas de nombres de Agent Skills y los límites de la extensión, construimos el manifiesto exacto de `skills/list` con digests SHA-256 y servimos cada archivo como un recurso `skill://` junto a una herramienta respaldada por FastAPI usando el SDK estable de Python.

A partir de aquí, los siguientes pasos naturales son cambiar a la extensión de skills integrada en el SDK cuando llegue a un release estable, agregar más skills que reutilicen las mismas herramientas y probar tus skills ejecutando un agente contra un conjunto fijo de entradas, como harías con cualquier otra parte de una API.

## Referencias

- [Agent Skills Specification](https://agentskills.io/specification)
- [SEP-2640: Skills Extension](https://modelcontextprotocol.io/seps/2640-skills-extension.md)
- [MCP Skills Extension Overview](https://modelcontextprotocol.io/extensions/skills/overview)
- [ext-skills repository](https://github.com/modelcontextprotocol/ext-skills)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [Python SDK skills extension PR #3485](https://github.com/modelcontextprotocol/python-sdk/pull/3485)
- [Agent Skills for Python is now released (Microsoft Agent Framework)](https://devblogs.microsoft.com/agent-framework/agent-skills-for-python-is-now-released/)
- [Scaling AI agents with open standards: MCP and the AAIF (Google Open Source Blog)](https://opensource.googleblog.com/2026/11/scaling-ai-agents-open-standards-mcp-aaif.html)
