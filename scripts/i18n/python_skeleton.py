"""Skeletons of Python code blocks, for scripts/i18n/markdown.mjs.

Reads a JSON array of code strings on stdin and writes a JSON array of
skeletons: the token stream without comments and with docstrings replaced by
one marker, so a translation may change comments and docstrings only. What
Python itself does not tokenize is compared verbatim.
"""

import ast
import io
import json
import sys
import textwrap
import tokenize

SKIPPED = {tokenize.COMMENT, tokenize.NL}
OWNERS = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)


def char_col(line, byte_col):
    """ast columns count UTF-8 bytes; tokenize columns count characters."""
    return len(line.encode("utf-8")[:byte_col].decode("utf-8", "replace"))


def docstring_spans(code, lines):
    """(start, end) positions of real docstrings: a plain str literal that is
    the first statement of the module, a class or a function."""
    try:
        tree = compile(
            code,
            "<block>",
            "exec",
            flags=ast.PyCF_ONLY_AST | ast.PyCF_ALLOW_TOP_LEVEL_AWAIT,
            dont_inherit=True,
        )
    except (SyntaxError, ValueError):
        return []
    spans = []
    for node in ast.walk(tree):
        if not isinstance(node, OWNERS) or not node.body:
            continue
        first = node.body[0]
        if (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
        ):
            start = (first.lineno, char_col(lines[first.lineno - 1], first.col_offset))
            end = (
                first.end_lineno,
                char_col(lines[first.end_lineno - 1], first.end_col_offset),
            )
            spans.append((start, end))
    return spans


def skeleton(code):
    code = textwrap.dedent(code.replace("\r\n", "\n"))
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(code).readline))
    except (tokenize.TokenError, SyntaxError):
        return "verbatim\n" + code
    lines = code.split("\n")
    spans = docstring_spans(code, lines)
    out = []
    in_docstring = None
    for tok in tokens:
        if tok.type in SKIPPED:
            continue
        span = next((s for s in spans if s[0] <= tok.start and tok.end <= s[1]), None)
        if span is not None:
            if span != in_docstring:
                out.append(["DOCSTRING", ""])
                in_docstring = span
            continue
        in_docstring = None
        out.append([tokenize.tok_name[tok.type], tok.string])
    return json.dumps(out, ensure_ascii=False)


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    codes = json.load(sys.stdin)
    json.dump([skeleton(code) for code in codes], sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
