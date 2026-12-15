// Checks a translated Markdown body against its English source on the same
// trees Astro renders (remark-parse + remark-gfm → remark-rehype → rehype-raw),
// so what is validated is exactly what gets published: no regex guesses about
// where code, HTML or links start and end.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { unified } from "unified";
import { Lexer } from "yaml";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import GithubSlugger from "github-slugger";
import remarkSmartypants from "remark-smartypants";

const markdown = unified().use(remarkParse).use(remarkGfm);
// What Astro's own Markdown stage does before user plugins (gfm, smartypants).
const astroMarkdown = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkSmartypants);
const markdownHast = unified().use(remarkRehype, { allowDangerousHtml: true });
const toHtml = unified()
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw);

const walk = (node, visit) => {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
};

// HTML properties that hold URLs (hast names, lowercased).
const URL_PROPS = new Set([
  "href",
  "src",
  "srcset",
  "action",
  "formaction",
  "poster",
  "data",
  "cite",
  "xlinkhref",
  "background",
  "ping",
  "longdesc",
  "usemap",
  "codebase",
  "manifest",
  "icon",
]);

const textOf = node =>
  node.type === "text" ? node.value : (node.children ?? []).map(textOf).join("");

const hasDescendant = (node, tagName) =>
  (node.children ?? []).some(
    child =>
      (child.type === "element" && child.tagName === tagName) ||
      hasDescendant(child, tagName)
  );

/** Items of `a` missing from `b`, counting repeats. */
const missingFrom = (a, b) => {
  const counts = new Map();
  for (const item of b) counts.set(item, (counts.get(item) ?? 0) + 1);
  const missing = [];
  for (const item of a) {
    const left = counts.get(item) ?? 0;
    if (left > 0) counts.set(item, left - 1);
    else missing.push(item);
  }
  return missing;
};

/**
 * The ids Astro gives the headings of a Markdown body, in order: an explicit
 * id is kept, otherwise github-slugger over the heading text after
 * smartypants (as Astro's rehypeHeadingIds does). Headings written as raw
 * HTML get an id only with `rawHtml`: in translations, whose raw HTML the
 * rehypeLocalizeLinks plugin parses before Astro assigns ids.
 */
export const headingIds = (body, { rawHtml = false } = {}) => {
  const slugger = new GithubSlugger();
  const ids = [];
  const mdast = astroMarkdown.runSync(astroMarkdown.parse(body));
  walk((rawHtml ? toHtml : markdownHast).runSync(mdast), node => {
    if (node.type !== "element" || !/^h[1-6]$/.test(node.tagName)) return;
    const explicit = node.properties?.id;
    if (typeof explicit === "string") {
      ids.push(explicit);
      return;
    }
    ids.push(slugger.slug(textOf(node)));
  });
  return ids;
};

/** Every id and name attribute a Markdown body renders (raw HTML included). */
export const explicitAnchors = body => {
  const anchors = new Set();
  walk(toHtml.runSync(markdown.parse(body)), node => {
    for (const key of ["id", "name"]) {
      const value = node.properties?.[key];
      if (typeof value === "string") anchors.add(value);
    }
  });
  return anchors;
};

/** Code, headings, images, rendered elements and URLs of a Markdown body. */
export const analyzeMarkdown = body => {
  const tree = markdown.parse(body);
  const facts = {
    code: [],
    inline: [],
    headings: [],
    images: [],
    textLength: 0,
    elements: [],
    urls: [],
  };
  walk(tree, node => {
    if (node.type === "code") {
      facts.code.push({ lang: (node.lang ?? "").toLowerCase(), value: node.value });
    } else if (node.type === "inlineCode") facts.inline.push(node.value);
    else if (node.type === "heading") facts.headings.push(node.depth);
    else if (node.type === "text") facts.textLength += node.value.length;
  });
  // Code that Markdown itself produced; any other <pre>/<code> is raw HTML.
  const markdownCode = new Set([
    ...facts.code.map(block => block.value),
    ...facts.inline,
  ]);
  facts.rawCode = [];
  walk(toHtml.runSync(tree), node => {
    if (node.type === "raw") facts.elements.push({ tag: "#raw", props: [] });
    if (node.type !== "element") return;
    if (node.tagName === "img") facts.images.push(String(node.properties?.src ?? ""));
    if (
      node.tagName === "code" ||
      (node.tagName === "pre" && !hasDescendant(node, "code"))
    ) {
      const text = textOf(node).replace(/\n$/, "");
      if (!markdownCode.has(text)) facts.rawCode.push(text);
    }
    const properties = node.properties ?? {};
    facts.elements.push({
      tag: node.tagName,
      props: Object.keys(properties)
        .map(name => name.toLowerCase())
        .sort(),
    });
    for (const [name, value] of Object.entries(properties)) {
      if (URL_PROPS.has(name.toLowerCase())) {
        for (const url of [value].flat()) {
          facts.urls.push({ where: `${node.tagName}.${name.toLowerCase()}`, url: String(url).trim() });
        }
      }
    }
  });
  return facts;
};

// ---------- code ----------

const PYTHON = new Set(["python", "py", "python3"]);
const HASH_COMMENTS = new Set([
  ...PYTHON,
  "bash",
  "sh",
  "shell",
  "zsh",
  "console",
  "shellsession",
  "yaml",
  "yml",
  "dockerfile",
  "docker",
  "toml",
  "ini",
  "conf",
  "r",
  "ruby",
  "rb",
  "perl",
  "makefile",
  "make",
  "powershell",
  "ps1",
  "cmake",
  "nginx",
  "properties",
  "env",
  "dotenv",
  "gitignore",
  "elixir",
  "nix",
]);
const SLASH_COMMENTS = new Set([
  "js",
  "javascript",
  "mjs",
  "cjs",
  "jsx",
  "ts",
  "typescript",
  "tsx",
  "java",
  "c",
  "cpp",
  "c++",
  "h",
  "hpp",
  "cs",
  "csharp",
  "go",
  "rust",
  "rs",
  "kotlin",
  "kt",
  "swift",
  "scala",
  "php",
  "jsonc",
  "json5",
  "groovy",
  "gradle",
  "dart",
  "proto",
  "glsl",
  "wgsl",
  "solidity",
  "zig",
]);
const DASH_COMMENTS = new Set(["sql", "lua", "haskell", "hs", "postgres", "psql", "plsql", "mysql", "sqlite"]);
// Plain text (directory trees, output): "  # note" annotations may be
// translated; everything else must match.
const TEXT_BLOCKS = new Set(["", "text", "txt", "plain", "plaintext", "tree", "output"]);
const BLOCK_COMMENTS = new Set([...SLASH_COMMENTS, "css", "scss", "less", "sql"]);
const MARKUP_COMMENTS = new Set(["html", "xml", "svg", "vue", "svelte", "markdown", "md", "mdx", "xhtml"]);

// String delimiters per language, so comment markers inside strings stay code.
const JS_LIKE = new Set(["js", "javascript", "mjs", "cjs", "jsx", "ts", "typescript", "tsx"]);
const YAML = new Set(["yaml", "yml"]);
const quotesFor = lang => {
  if (JS_LIKE.has(lang)) return ['"', "'", "`"];
  if (lang === "rust" || lang === "rs") return ['"'];
  if (SLASH_COMMENTS.has(lang) || DASH_COMMENTS.has(lang)) return ['"', "'"];
  if (YAML.has(lang) || ["css", "scss", "less", "toml"].includes(lang)) return ['"', "'"];
  if (["bash", "sh", "shell", "zsh", "ruby", "rb", "perl", "r", "powershell", "ps1"].includes(lang)) {
    return ['"', "'"];
  }
  return []; // ini, text, console...: no string tracking
};

const SHELL = new Set(["bash", "sh", "shell", "zsh", "console", "shellsession"]);

// Languages whose comments only start lines (a `#` later on is data).
const LINE_START_COMMENTS = new Set([
  "dockerfile",
  "docker",
  "ini",
  "conf",
  "properties",
  "env",
  "dotenv",
  "gitignore",
]);

/**
 * Whether a line comment marker at `i` starts a comment: `#` after
 * whitespace (not `a#b`, not a shebang; in shells not after command
 * substitutions, expansions or heredocs on the same line), `//` but not in `https://`,
 * `--` before whitespace (MySQL's rule, the strictest); only at the start of
 * a line for LINE_START_COMMENTS languages.
 */
const startsComment = (code, i, marker, { lineStartOnly, shell }) => {
  const prefix = code.slice(code.lastIndexOf("\n", i - 1) + 1, i);
  if (lineStartOnly && prefix.trim() !== "") return false;
  if (marker === "#" && code[i + 1] === "!") return false;
  const previous = i === 0 ? "\n" : code[i - 1];
  if (marker === "//") return !/[:/\\]/.test(previous);
  if (marker === "--") return /^(\s|$)/.test(code.slice(i + 2, i + 3));
  // Quotes nested in substitutions are beyond the scanner: no comment after them.
  if (shell && /`|\$[({]|<</.test(prefix)) return false;
  return /\s/.test(previous); // "#", "# "
};

// Where a `/` starts a JavaScript regex literal rather than a division.
const REGEX_CONTEXT =
  /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of|void|delete|throw|new|yield|await|else|do))\s*$/;

/** End of the JS regex literal starting at `i`, or -1 if there is none. */
const regexEnd = (code, i) => {
  let inClass = false;
  for (let j = i + 1; j < code.length; j++) {
    const ch = code[j];
    if (ch === "\n") return -1;
    if (ch === "\\") j++;
    else if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      let end = j + 1;
      while (/[a-z]/i.test(code[end] ?? "")) end++;
      return end;
    }
  }
  return -1;
};

// Heredoc starts on a line (`<<EOF`, `<<-EOF`, `<<'EOF'`, `<<"EOF"`, `<<\EOF`), not `<<<`.
const HEREDOC = /(?<!<)<<(?!<)(-?)\s*(?:\\|(['"]))?([A-Za-z_][\w.-]*)\2?/g;

/**
 * Removes the comments of a language outside its string literals: line
 * comments that start with one of `markers` and `blocks` ([open, close]
 * pairs). Only what a comment took goes: the comment, the spaces before it
 * on its line, and its line when nothing else is left there; a block
 * comment that spans lines leaves one line break. Everything else (blank
 * lines and spaces inside strings, regex literals, YAML block scalars, shell
 * heredocs) stays exactly as it is. A block comment that never closes makes
 * the whole block compare verbatim.
 */
const stripComments = (code, { markers, blocks, quotes, yaml, shell, jsRegex, lineStartOnly }) => {
  let out = "";
  let inString = null; // the closing delimiter while inside a string
  let lostComment = false; // the current line had a comment removed
  let blockScalar = null; // {indent} of a YAML block scalar
  const heredocs = []; // pending heredoc terminators, in order
  let i = 0;
  const lineStart = () => out.lastIndexOf("\n") + 1;
  const removeComment = () => {
    out = out.replace(/[ \t]*$/, "");
    lostComment = true;
  };
  const newline = () => {
    const line = out.slice(lineStart());
    if (!inString && yaml && /(?:^|[:?-])\s*[|>][1-9+-]{0,2}\s*$/.test(line)) {
      blockScalar = { indent: line.match(/^ */)[0].length };
    }
    if (!inString && shell) {
      // Heredoc operators outside quoted text only.
      const unquoted = line.replace(
        /(<<-?\s*)?('[^']*'|"(?:\\.|[^"\\])*")/g,
        (quoted, operator) => (operator ? quoted : "")
      );
      for (const m of unquoted.matchAll(HEREDOC)) {
        heredocs.push({ end: m[3], tabs: m[1] === "-" });
      }
    }
    if (lostComment && line.trim() === "") out = out.slice(0, lineStart());
    else out += "\n";
    lostComment = false;
  };
  const copyLine = () => {
    const nl = code.indexOf("\n", i);
    const end = nl === -1 ? code.length : nl;
    const line = code.slice(i, end);
    out += line + (nl === -1 ? "" : "\n");
    i = nl === -1 ? code.length : nl + 1;
    return line;
  };
  while (i < code.length) {
    const atLineStart = i === 0 || code[i - 1] === "\n";
    // Heredoc bodies and YAML block scalars are text: copied as they are.
    if (atLineStart && !inString && heredocs.length) {
      const line = copyLine();
      const { end, tabs } = heredocs[0];
      if ((tabs ? line.replace(/^\t+/, "") : line) === end) heredocs.shift();
      continue;
    }
    if (atLineStart && !inString && blockScalar) {
      const nl = code.indexOf("\n", i);
      const line = code.slice(i, nl === -1 ? code.length : nl);
      if (line.trim() === "" || line.match(/^ */)[0].length > blockScalar.indent) {
        copyLine();
        continue;
      }
      blockScalar = null;
    }
    const ch = code[i];
    if (inString) {
      // Escapes: everywhere but YAML single quotes, where '' is a quote.
      if (ch === "\\" && !((yaml || shell) && inString === "'")) {
        out += code.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (yaml && inString === "'" && code.startsWith("''", i)) {
        out += "''";
        i += 2;
        continue;
      }
      // Strings end at their quote; outside JS template literals and YAML
      // (whose quoted scalars may span lines) also at the end of the line.
      if (ch === inString || (ch === "\n" && inString !== "`" && !yaml && !shell)) {
        inString = null;
      }
      if (ch === "\n") newline();
      else out += ch;
      i++;
      continue;
    }
    if (ch === "\n") {
      newline();
      i++;
      continue;
    }
    // In YAML a quote opens a string only where a scalar starts.
    const opensString =
      quotes.includes(ch) && (!yaml || /(^|[:\-[{,?]\s*|^\s*)$/.test(out.slice(lineStart())));
    if (opensString) {
      inString = ch;
      out += ch;
      i++;
      continue;
    }
    if (jsRegex && ch === "/" && !"/*".includes(code[i + 1]) && REGEX_CONTEXT.test(out)) {
      const end = regexEnd(code, i);
      if (end !== -1) {
        out += code.slice(i, end);
        i = end;
        continue;
      }
    }
    const block = blocks.find(([open]) => code.startsWith(open, i));
    if (block) {
      const close = code.indexOf(block[1], i + block[0].length);
      if (close === -1) return `verbatim\n${code}`;
      const end = close + block[1].length;
      const spansLines = code.slice(i, end).includes("\n");
      removeComment();
      if (spansLines) {
        newline();
        lostComment = true;
      }
      i = end;
      continue;
    }
    const marker = markers.find(
      m => code.startsWith(m, i) && startsComment(code, i, m, { lineStartOnly, shell })
    );
    if (marker) {
      const end = code.indexOf("\n", i);
      removeComment();
      i = end === -1 ? code.length : end;
      continue;
    }
    out += ch;
    i++;
  }
  if (lostComment && out.slice(lineStart()).trim() === "") out = out.slice(0, lineStart());
  return out;
};

// ---------- Python ----------

const PYTHON_SCRIPT = fileURLToPath(new URL("./python_skeleton.py", import.meta.url));
let python;
/** A Python 3.8+ interpreter: $I18N_PYTHON, python3 or python. */
const pythonCommand = () => {
  if (python) return python;
  const candidates = [process.env.I18N_PYTHON, "python3", "python"].filter(Boolean);
  for (const command of candidates) {
    try {
      execFileSync(command, ["-c", "import sys; sys.exit(sys.version_info < (3, 8))"], {
        stdio: "ignore",
        timeout: 20_000,
      });
      python = command;
      return python;
    } catch {
      // try the next one
    }
  }
  throw new Error("Python 3.8+ is needed to validate Python code blocks (set I18N_PYTHON)");
};

/**
 * Skeletons of Python code blocks, in one Python run (scripts/i18n/
 * python_skeleton.py): the token stream without comments and with real
 * docstrings (per Python's own ast) replaced by a marker.
 */
export const pythonSkeletons = values =>
  values.length === 0
    ? []
    : JSON.parse(
        execFileSync(pythonCommand(), [PYTHON_SCRIPT], {
          input: JSON.stringify(values),
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
          timeout: 120_000,
        })
      );

/**
 * `code` without the comments at `ranges` ([start, end) offsets, in order),
 * with the same rules as stripComments: a comment goes with the spaces
 * before it, and its line when nothing else is left there; one that spans
 * lines leaves a line break.
 */
const removeCommentRanges = (code, ranges) => {
  if (/[\uE000\uE001]/.test(code)) return `verbatim\n${code}`;
  let marked = "";
  let at = 0;
  for (const [start, end] of ranges) {
    const comment = code.slice(start, end);
    marked += code.slice(at, start) + (comment.includes("\n") ? "\uE001" : "\uE000");
    at = end;
  }
  marked = (marked + code.slice(at))
    .replace(/[ \t]*([\uE000\uE001])/g, "$1")
    .replace(/\uE001/g, "\uE000\n\uE000");
  return marked
    .split("\n")
    .filter(line => !(line.includes("\uE000") && line.replace(/\uE000/g, "").trim() === ""))
    .map(line => line.replace(/\uE000/g, ""))
    .join("\n");
};

const SCRIPT_KINDS = {
  js: ts.ScriptKind.JS,
  javascript: ts.ScriptKind.JS,
  mjs: ts.ScriptKind.JS,
  cjs: ts.ScriptKind.JS,
  jsx: ts.ScriptKind.JSX,
  ts: ts.ScriptKind.TS,
  typescript: ts.ScriptKind.TS,
  tsx: ts.ScriptKind.TSX,
};

/** Comment ranges of JS/TS code per the TypeScript parser, or null if it does not parse. */
const scriptComments = (code, lang) => {
  const kind = SCRIPT_KINDS[lang];
  const file = ts.createSourceFile(`block.${lang}`, code, ts.ScriptTarget.Latest, true, kind);
  if (file.parseDiagnostics.length) return null;
  const ranges = new Map();
  const add = list => {
    for (const r of list ?? []) ranges.set(r.pos, [r.pos, r.end]);
  };
  const visit = node => {
    add(ts.getLeadingCommentRanges(code, node.pos));
    add(ts.getTrailingCommentRanges(code, node.end));
    if (node.kind !== ts.SyntaxKind.JsxText) node.getChildren(file).forEach(visit);
  };
  visit(file);
  return [...ranges.values()].sort((a, b) => a[0] - b[0]);
};

// Lexer tokens that mark structure and take no source text.
const YAML_CONTROL = new Set(["\u{FEFF}", "\u0002", "\u0018", "\u001f"]);

/** Comment ranges of YAML per the yaml lexer, or null if its tokens do not rebuild the text. */
const yamlComments = code => {
  const ranges = [];
  let at = 0;
  for (const token of new Lexer().lex(code)) {
    if (YAML_CONTROL.has(token)) continue;
    if (token.startsWith("#")) ranges.push([at, at + token.length]);
    at += token.length;
  }
  return at === code.length ? ranges : null;
};

/**
 * A code block without what translators may translate: comments of its
 * language and Python docstrings. Everything else must match the source;
 * blocks in other languages, or that their parser rejects, must match
 * exactly. Python, JS/TS and YAML comments come from real tokenizers; the
 * rest from a conservative string-aware scanner.
 */
export const codeSkeleton = (lang, value) => {
  const code = value.replace(/\r\n/g, "\n");
  if (PYTHON.has(lang)) return pythonSkeletons([code])[0];
  if (SCRIPT_KINDS[lang] !== undefined) {
    const ranges = scriptComments(code, lang);
    return ranges ? removeCommentRanges(code, ranges) : `verbatim\n${code}`;
  }
  if (YAML.has(lang)) {
    const ranges = yamlComments(code);
    return ranges ? removeCommentRanges(code, ranges) : `verbatim\n${code}`;
  }
  return stripComments(code, {
    markers: [
      ...(HASH_COMMENTS.has(lang) ? ["#"] : []),
      ...(SLASH_COMMENTS.has(lang) ? ["//"] : []),
      ...(DASH_COMMENTS.has(lang) ? ["--"] : []),
      ...(TEXT_BLOCKS.has(lang) ? ["# "] : []),
    ],
    blocks: [
      ...(BLOCK_COMMENTS.has(lang) ? [["/*", "*/"]] : []),
      ...(MARKUP_COMMENTS.has(lang) ? [["<!--", "-->"]] : []),
    ],
    quotes: quotesFor(lang),
    shell: SHELL.has(lang),
    lineStartOnly: LINE_START_COMMENTS.has(lang),
  });
};

/** Skeletons of many blocks; Python ones in a single Python run. */
const codeSkeletons = blocks => {
  const python = pythonSkeletons(
    blocks.filter(b => PYTHON.has(b.lang)).map(b => b.value.replace(/\r\n/g, "\n"))
  );
  let next = 0;
  return blocks.map(b => (PYTHON.has(b.lang) ? python[next++] : codeSkeleton(b.lang, b.value)));
};

// ---------- validation ----------

// Elements Markdown itself produces: allowed even when the source has none.
const MARKDOWN_ELEMENTS = new Set([
  "p",
  "em",
  "strong",
  "del",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "br",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);
const MARKDOWN_ATTRIBUTES = {
  a: ["href", "title"],
  img: ["alt", "src", "title"],
  code: ["classname"],
  th: ["align"],
  td: ["align"],
  ol: ["start"],
};

const signature = ({ tag, props }) => `${tag}[${props.join(",")}]`;

const allowedElement = (element, sourceSignatures) =>
  sourceSignatures.has(signature(element)) ||
  (MARKDOWN_ELEMENTS.has(element.tag) && element.props.length === 0) ||
  (element.tag in MARKDOWN_ATTRIBUTES &&
    element.props.every(p => MARKDOWN_ATTRIBUTES[element.tag].includes(p)));

/** A translated internal link may carry the locale prefix of its translation. */
const stripLocale = (url, locale) =>
  locale && (url === `/${locale}` || url.startsWith(`/${locale}/`))
    ? url.slice(locale.length + 1) || "/"
    : url;

const MIN_LENGTH_RATIO = 0.6;

/** Problems of a translated body compared with its source body; [] if none. */
export const validateBody = (body, sourceBody, locale) => {
  const translated = analyzeMarkdown(body);
  const source = analyzeMarkdown(sourceBody);
  const errors = new Set();

  const sameShape =
    translated.code.length === source.code.length &&
    translated.code.every((block, i) => block.lang === source.code[i].lang);
  if (!sameShape) {
    errors.add("code blocks differ from the source (count or languages)");
  } else {
    const skeletons = codeSkeletons([...source.code, ...translated.code]);
    source.code.forEach((block, i) => {
      if (skeletons[i] !== skeletons[source.code.length + i]) {
        errors.add(`code block ${i + 1} differs from the source (only comments may change)`);
      }
    });
  }
  const sourceInline = new Set(source.inline);
  const translatedInline = new Set(translated.inline);
  for (const code of translatedInline) {
    if (!sourceInline.has(code)) errors.add(`inline code not in the source: ${code.slice(0, 80)}`);
  }
  for (const code of sourceInline) {
    if (!translatedInline.has(code)) errors.add(`inline code dropped from the source: ${code.slice(0, 80)}`);
  }
  // Code written as raw HTML (<pre>, <code>) must match exactly.
  for (const code of missingFrom(translated.rawCode, source.rawCode)) {
    errors.add(`HTML code not in the source: ${code.slice(0, 80)}`);
  }
  for (const code of missingFrom(source.rawCode, translated.rawCode)) {
    errors.add(`HTML code dropped from the source: ${code.slice(0, 80)}`);
  }

  if (translated.headings.join() !== source.headings.join()) {
    errors.add("headings differ from the source (count or levels)");
  }
  if ([...translated.images].sort().join(" ") !== [...source.images].sort().join(" ")) {
    errors.add("images differ from the source");
  }

  const sourceSignatures = new Set(source.elements.map(signature));
  for (const element of translated.elements) {
    if (!allowedElement(element, sourceSignatures)) {
      errors.add(`HTML not in the source: <${signature(element)}>`);
    }
  }

  // Every link and image keeps its element, attribute and number of uses;
  // in-page anchors follow translated headings and are not compared.
  const keyed = (facts, strip) =>
    facts.urls
      .filter(({ url }) => !url.startsWith("#"))
      .map(({ where, url }) => `${where} ${strip ? stripLocale(url, locale) : url}`);
  for (const item of missingFrom(keyed(translated, true), keyed(source, false))) {
    errors.add(`link not in the source: ${item.slice(0, 140)}`);
  }
  for (const item of missingFrom(keyed(source, false), keyed(translated, true))) {
    errors.add(`link dropped from the source: ${item.slice(0, 140)}`);
  }

  if (
    source.textLength > 300 &&
    translated.textLength < source.textLength * MIN_LENGTH_RATIO
  ) {
    errors.add("translation is too short compared with the source");
  }
  return [...errors];
};
