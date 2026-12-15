"""Skeletons of Python code blocks, for scripts/i18n/markdown.mjs.

Reads a JSON array of code strings on stdin and writes a JSON array of
skeletons: the token stream without comments and with docstrings replaced by
one marker, so a translation may change comments and docstrings only. Every
token keeps its exact text (f-strings and t-strings their whole source
span); what Python cannot tokenize is compared verbatim.
"""

import ast
import io
import json
import re
import sys
import tokenize

OWNERS = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
# PEP 263: an encoding declaration on line 1 or 2 is not just a comment.
CODING = re.compile(r"^[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+")
TEMPLATE_START = {
    getattr(tokenize, name) for name in ("FSTRING_START", "TSTRING_START") if hasattr(tokenize, name)
}
TEMPLATE_END = {
    getattr(tokenize, name) for name in ("FSTRING_END", "TSTRING_END") if hasattr(tokenize, name)
}


def parse(code):
    """The ast of a snippet and the number of lines added to parse it: an
    indented snippet (a method, a block body) is parsed as the body of
    `if 1:`, which shifts lines but no column."""
    for prefix in ("", "if 1:\n"):
        try:
            tree = compile(
                prefix + code,
                "<block>",
                "exec",
                flags=ast.PyCF_ONLY_AST | ast.PyCF_ALLOW_TOP_LEVEL_AWAIT,
                dont_inherit=True,
            )
            return tree, prefix.count("\n")
        except (SyntaxError, ValueError):
            continue
    return None, 0


def char_col(line, byte_col):
    """ast columns count UTF-8 bytes; tokenize columns count characters."""
    return len(line.encode("utf-8")[:byte_col].decode("utf-8", "replace"))


def docstring_spans(code):
    """(start, end) positions of real docstrings: a plain str literal that is
    the first statement of the module, a class or a function."""
    tree, shift = parse(code)
    if tree is None:
        return []
    lines = code.split("\n")
    spans = []
    for node in ast.walk(tree):
        if not isinstance(node, OWNERS) or not node.body:
            continue
        first = node.body[0]
        if (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
            and first.lineno > shift
        ):
            start_line = first.lineno - shift
            end_line = first.end_lineno - shift
            spans.append(
                (
                    (start_line, char_col(lines[start_line - 1], first.col_offset)),
                    (end_line, char_col(lines[end_line - 1], first.end_col_offset)),
                )
            )
    return spans


def skeleton(code):
    code = code.replace("\r\n", "\n")
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(code).readline))
    except (tokenize.TokenError, SyntaxError):
        return "verbatim\n" + code
    lines = code.split("\n")
    offsets = [0]
    for line in lines:
        offsets.append(offsets[-1] + len(line) + 1)

    def text(start, end):
        return code[offsets[start[0] - 1] + start[1] : offsets[end[0] - 1] + end[1]]

    spans = docstring_spans(code)
    out = []
    in_docstring = None
    template_depth = 0
    template_start = None
    for tok in tokens:
        if template_depth:
            if tok.type in TEMPLATE_START:
                template_depth += 1
            elif tok.type in TEMPLATE_END:
                template_depth -= 1
                if template_depth == 0:
                    out.append(["TEMPLATE", text(template_start, tok.end)])
            continue
        if tok.type in TEMPLATE_START:
            template_depth = 1
            template_start = tok.start
            in_docstring = None
            continue
        if tok.type == tokenize.NL:
            continue
        if tok.type == tokenize.COMMENT:
            if tok.start[0] <= 2 and CODING.match(tok.string):
                out.append(["COMMENT", tok.string])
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
