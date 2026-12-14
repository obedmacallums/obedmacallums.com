#!/usr/bin/env python3
"""Static checks for the code blocks of a blog post.

Usage: python3 scripts/check-post-code.py src/content/blog/<slug>.md [...]

For every fenced code block it checks, by language:
  - python: syntax (ast). All python blocks of a post are then joined in
    order, as a reader would paste them into one script, and checked for
    names that are never defined (pyflakes, if installed) and for names
    used at module level before the block that defines them.
  - bash / sh / shell: syntax with `bash -n` (a leading `$ ` prompt is removed
    and placeholders like `<branch-name>` are accepted).
  - json: parses with json.loads.
  - yaml / yml: parses with yaml.safe_load_all (if PyYAML is installed).
  - js / javascript / mjs: syntax with `node --check` (if node is installed).

Put `<!-- code-check: skip -->` on the line right before a block that is an
intentional fragment (output, pseudo-code, partial diff...). Use it rarely.

Exits with status 1 if any check fails.
"""

from __future__ import annotations

import ast
import builtins
import json
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

FENCE = re.compile(r"^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)[^\n]*$")
SKIP_MARK = "<!-- code-check: skip -->"
LANG_ALIASES = {
    "py": "python",
    "python3": "python",
    "sh": "bash",
    "shell": "bash",
    "zsh": "bash",
    "yml": "yaml",
    "javascript": "js",
    "mjs": "js",
}


@dataclass
class Block:
    lang: str
    code: str
    line: int  # line number of the opening fence (1-based)
    skip: bool


def extract_blocks(text: str) -> list[Block]:
    blocks: list[Block] = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = FENCE.match(lines[i])
        if not m:
            i += 1
            continue
        indent, fence, lang = m.groups()
        start = i
        prev = next((l.strip() for l in reversed(lines[:start]) if l.strip()), "")
        body: list[str] = []
        i += 1
        while i < len(lines) and not lines[i].strip().startswith(fence):
            line = lines[i]
            body.append(line[len(indent):] if line.startswith(indent) else line)
            i += 1
        lang = LANG_ALIASES.get(lang.lower(), lang.lower())
        blocks.append(Block(lang, "\n".join(body) + "\n", start + 1, prev == SKIP_MARK))
        i += 1
    return blocks


# ---------------------------------------------------------------- python ---


class _Loads(ast.NodeVisitor):
    """Collect names read at module level, not inside function/class bodies."""

    def __init__(self) -> None:
        self.names: list[tuple[str, int]] = []

    def visit_Name(self, node: ast.Name) -> None:
        if isinstance(node.ctx, ast.Load):
            self.names.append((node.id, node.lineno))

    def _skip_body(self, node: ast.AST) -> None:
        # Decorators, defaults and annotations run at definition time.
        for dec in getattr(node, "decorator_list", []):
            self.visit(dec)
        args = getattr(node, "args", None)
        if isinstance(args, ast.arguments):
            for d in args.defaults + [d for d in args.kw_defaults if d]:
                self.visit(d)
        for base in getattr(node, "bases", []):
            self.visit(base)

    visit_FunctionDef = visit_AsyncFunctionDef = visit_ClassDef = _skip_body

    def visit_Lambda(self, node: ast.Lambda) -> None:
        pass

    def _comprehension(self, node: ast.AST) -> None:
        # Only the first iterable is evaluated in the enclosing scope.
        self.visit(node.generators[0].iter)

    visit_ListComp = visit_SetComp = visit_DictComp = visit_GeneratorExp = _comprehension


def _defined_names(stmt: ast.stmt) -> set[str]:
    names: set[str] = set()
    if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return {stmt.name}
    if isinstance(stmt, (ast.Import, ast.ImportFrom)):
        for alias in stmt.names:
            names.add((alias.asname or alias.name).split(".")[0])
        return names
    for node in ast.walk(stmt):
        if isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            names.add(node.id)
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.add(node.name)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            for alias in node.names:
                names.add((alias.asname or alias.name).split(".")[0])
        elif isinstance(node, ast.ExceptHandler) and node.name:
            names.add(node.name)
    return names


def check_python(blocks: list[Block], errors: list[str]) -> None:
    script_parts: list[str] = []
    line_map: list[int] = []  # script line -> post line
    for b in blocks:
        try:
            ast.parse(b.code)
        except SyntaxError as e:
            post_line = b.line + (e.lineno or 0)
            errors.append(f"line {post_line}: python syntax error: {e.msg}")
            continue
        script_parts.append(b.code)
        line_map.extend(b.line + 1 + k for k in range(b.code.count("\n")))

    if not script_parts:
        return
    script = "".join(script_parts)
    tree = ast.parse(script)

    def post_line(script_line: int) -> int:
        return line_map[script_line - 1] if 0 < script_line <= len(line_map) else 0

    # Names used at module level before the statement that defines them.
    defined_later: dict[str, int] = {}
    for stmt in tree.body:
        for name in _defined_names(stmt):
            defined_later.setdefault(name, stmt.lineno)
    defined: set[str] = set(dir(builtins))
    early: set[str] = set()
    for stmt in tree.body:
        own = _defined_names(stmt)
        loads = _Loads()
        loads.visit(stmt)
        for name, lineno in loads.names:
            if name in defined or name in own:
                continue
            if name in defined_later and defined_later[name] > stmt.lineno:
                early.add(name)
                errors.append(
                    f"line {post_line(lineno)}: python: `{name}` is used before the "
                    f"block that defines it (line {post_line(defined_later[name])})"
                )
        defined |= own

    # Names never defined anywhere (needs pyflakes).
    try:
        from pyflakes import api as flakes_api
        from pyflakes import reporter as flakes_reporter
    except ImportError:
        print("warning: pyflakes not installed, skipping undefined-name check")
        return

    class Collector(flakes_reporter.Reporter):
        def __init__(self) -> None:
            pass

        def flake(self, message) -> None:  # noqa: ANN001
            text = message.message % message.message_args
            if message.message_args and message.message_args[0] in early:
                return  # already reported as used before definition
            if "undefined name" in text or "referenced before assignment" in text:
                errors.append(f"line {post_line(message.lineno)}: python: {text}")

        def syntaxError(self, *args) -> None:  # noqa: ANN002, N802
            pass

        def unexpectedError(self, *args) -> None:  # noqa: ANN002, N802
            pass

    flakes_api.check(script, "post.py", Collector())


# ------------------------------------------------------------------ other ---


def check_bash(b: Block, errors: list[str]) -> None:
    code = "\n".join(re.sub(r"^\$ ", "", l) for l in b.code.splitlines()) + "\n"
    # Placeholders such as <branch-name> or <your file> are not real redirections.
    code = re.sub(r"<[A-Za-z][\w .:/@-]*>", "PLACEHOLDER", code)
    r = subprocess.run(["bash", "-n"], input=code, capture_output=True, text=True)
    if r.returncode != 0:
        msg = r.stderr.strip().replace("bash: ", "")
        errors.append(f"line {b.line}: bash syntax error: {msg}")


def check_json(b: Block, errors: list[str]) -> None:
    try:
        json.loads(b.code)
    except json.JSONDecodeError as e:
        errors.append(f"line {b.line + e.lineno}: invalid json: {e.msg}")


def check_yaml(b: Block, errors: list[str]) -> None:
    try:
        import yaml
    except ImportError:
        print("warning: PyYAML not installed, skipping yaml blocks")
        return
    try:
        list(yaml.safe_load_all(b.code))
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        line = b.line + 1 + mark.line if mark else b.line
        errors.append(f"line {line}: invalid yaml: {getattr(e, 'problem', e)}")


def check_js(b: Block, errors: list[str]) -> None:
    node = shutil.which("node")
    if not node:
        return
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False) as f:
        f.write(b.code)
    r = subprocess.run([node, "--check", f.name], capture_output=True, text=True)
    Path(f.name).unlink(missing_ok=True)
    if r.returncode != 0:
        detail = next((l for l in r.stderr.splitlines() if "Error" in l), r.stderr.strip())
        errors.append(f"line {b.line}: js syntax error: {detail}")


def check_file(path: Path) -> list[str]:
    errors: list[str] = []
    blocks = [b for b in extract_blocks(path.read_text(encoding="utf-8")) if not b.skip]
    check_python([b for b in blocks if b.lang == "python"], errors)
    for b in blocks:
        {"bash": check_bash, "json": check_json, "yaml": check_yaml, "js": check_js}.get(
            b.lang, lambda *_: None
        )(b, errors)
    counts: dict[str, int] = {}
    for b in blocks:
        counts[b.lang or "plain"] = counts.get(b.lang or "plain", 0) + 1
    summary = ", ".join(f"{n} {lang}" for lang, n in sorted(counts.items()))
    print(f"{path}: {len(blocks)} blocks checked ({summary or 'none'})")
    return errors


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    failed = False
    for arg in argv:
        errors = check_file(Path(arg))
        for err in sorted(set(errors), key=lambda e: int(re.match(r"line (\d+)", e).group(1))):
            print(f"  {arg}:{err}")
        failed |= bool(errors)
    print("FAILED" if failed else "OK")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
