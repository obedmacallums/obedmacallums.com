// Checks a translated Markdown body against its English source on the same
// trees Astro renders (remark-parse + remark-gfm → remark-rehype → rehype-raw),
// so what is validated is exactly what gets published: no regex guesses about
// where code, HTML or links start and end.
import { unified } from "unified";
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
 * smartypants (as Astro's rehypeHeadingIds does).
 */
export const headingIds = body => {
  const slugger = new GithubSlugger();
  const ids = [];
  const mdast = astroMarkdown.runSync(astroMarkdown.parse(body));
  walk(toHtml.runSync(mdast), node => {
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
  "astro",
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
const MARKUP_COMMENTS = new Set(["html", "xml", "svg", "vue", "svelte", "astro", "markdown", "md", "mdx", "xhtml"]);

// String delimiters per language, so comment markers inside strings stay code.
const JS_LIKE = new Set(["js", "javascript", "mjs", "cjs", "jsx", "ts", "typescript", "tsx", "astro"]);
const quotesFor = lang => {
  if (PYTHON.has(lang)) return { chars: ['"', "'"], triple: true };
  if (JS_LIKE.has(lang)) return { chars: ['"', "'", "`"], triple: false };
  if (lang === "rust" || lang === "rs") return { chars: ['"'], triple: false };
  if (SLASH_COMMENTS.has(lang) || DASH_COMMENTS.has(lang)) {
    return { chars: ['"', "'"], triple: false };
  }
  if (["bash", "sh", "shell", "zsh", "ruby", "rb", "perl", "r", "powershell", "ps1"].includes(lang)) {
    return { chars: ['"', "'"], triple: false };
  }
  return { chars: [], triple: false }; // yaml, ini, text, console...: no string tracking
};

/**
 * Removes line comments that start with one of `markers` (at line start or
 * after whitespace), skipping anything inside string literals.
 */
const stripLineComments = (code, markers, quotes) => {
  let out = "";
  let inString = null; // the closing delimiter while inside a string
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (inString) {
      if (inString.length === 3 && code.startsWith(inString, i)) {
        out += inString;
        i += 3;
        inString = null;
      } else if (inString.length === 1 && ch === "\\") {
        out += code.slice(i, i + 2);
        i += 2;
      } else {
        if ((inString.length === 1 && ch === inString) || (ch === "\n" && inString !== "`" && inString.length === 1)) {
          inString = null;
        }
        out += ch;
        i++;
      }
      continue;
    }
    const triple = quotes.triple ? ['"""', "'''"].find(q => code.startsWith(q, i)) : undefined;
    if (triple) {
      inString = triple;
      out += triple;
      i += 3;
      continue;
    }
    if (quotes.chars.includes(ch)) {
      inString = ch;
      out += ch;
      i++;
      continue;
    }
    const atBoundary = i === 0 || /\s/.test(code[i - 1]);
    const marker =
      atBoundary &&
      markers.find(m => code.startsWith(m, i) && !(m === "#" && code[i + 1] === "!"));
    if (marker) {
      const end = code.indexOf("\n", i);
      i = end === -1 ? code.length : end;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
};

// ---------- Python ----------

const STRING_PREFIX = /^(?:[rRuUfFbBtT]|[rR][bBfFtT]|[bBfFtT][rR])$/;

/**
 * Python tokens that matter for comments and docstrings: strings (with their
 * prefix), comments, logical-line ends (newlines outside brackets, not after
 * a backslash) and every other significant token, with their offsets.
 */
const pythonTokens = code => {
  const tokens = [];
  let depth = 0;
  let i = 0;
  const push = (type, start, end) =>
    tokens.push({ type, start, end, text: code.slice(start, end) });
  const readString = (start, quoteAt) => {
    const triple = ['"""', "'''"].find(q => code.startsWith(q, quoteAt));
    const quote = triple ?? code[quoteAt];
    let j = quoteAt + quote.length;
    while (j < code.length) {
      if (code[j] === "\\") j += 2;
      else if (code.startsWith(quote, j)) {
        j += quote.length;
        break;
      } else if (!triple && code[j] === "\n") break;
      else j++;
    }
    const end = Math.min(j, code.length);
    push("string", start, end);
    return end;
  };
  while (i < code.length) {
    const ch = code[i];
    if (ch === "#") {
      const end = code.indexOf("\n", i);
      push("comment", i, end === -1 ? code.length : end);
      i = end === -1 ? code.length : end;
    } else if (ch === "\\" && code[i + 1] === "\n") {
      i += 2;
    } else if (ch === "\n") {
      if (depth === 0) push("newline", i, i + 1);
      i++;
    } else if (/\s/.test(ch)) {
      i++;
    } else if (ch === '"' || ch === "'") {
      i = readString(i, i);
    } else if (/[A-Za-z_\u0080-￿]/.test(ch)) {
      const name = code.slice(i).match(/^[\w\u0080-￿]+/)[0];
      const after = i + name.length;
      if (
        STRING_PREFIX.test(name) &&
        (code[after] === '"' || code[after] === "'")
      ) {
        i = readString(i, after);
      } else {
        push("name", i, after);
        i = after;
      }
    } else {
      if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth = Math.max(0, depth - 1);
      push("op", i, i + 1);
      i++;
    }
  }
  return tokens;
};

/** A `def`, `async def` or `class` header: the line that opens its body. */
const isDefinitionHeader = line => {
  const first = line[0]?.text === "async" ? line[1]?.text : line[0]?.text;
  return (first === "def" || first === "class") && line.at(-1)?.text === ":";
};

/**
 * Python code without comments and with docstrings replaced by `""`. A
 * docstring is a string literal that is a whole logical line and either the
 * first statement of the module or the first one after a `def`/`class`
 * header; any other string (dict values, assignments, f-strings...) is code.
 */
const stripPython = code => {
  const tokens = pythonTokens(code);
  const lines = [[]];
  for (const token of tokens) {
    if (token.type === "comment") continue;
    if (token.type === "newline") {
      if (lines.at(-1).length) lines.push([]);
    } else lines.at(-1).push(token);
  }
  const statements = lines.filter(line => line.length);
  const docstrings = new Set();
  statements.forEach((line, n) => {
    if (!line.every(t => t.type === "string")) return;
    if (line.some(t => /^[^"']*[fFtT]/.test(t.text))) return;
    if (n === 0 || isDefinitionHeader(statements[n - 1])) {
      for (const t of line) docstrings.add(t);
    }
  });
  let out = "";
  let at = 0;
  for (const token of tokens) {
    if (token.type !== "comment" && !docstrings.has(token)) continue;
    out += code.slice(at, token.start) + (token.type === "comment" ? "" : '""');
    at = token.end;
  }
  return out + code.slice(at);
};

/**
 * A code block without what translators may translate: comments of its
 * language and Python docstrings. Indentation, strings and every other
 * character must match the source; blocks in unknown languages must match
 * exactly (except blank lines and trailing spaces).
 */
export const codeSkeleton = (lang, value) => {
  let code = value.replace(/\r\n/g, "\n");
  const lines = text =>
    text
      .split("\n")
      .map(line => line.trimEnd())
      .filter(line => line.trim() !== "")
      .join("\n");
  if (PYTHON.has(lang)) return lines(stripPython(code));
  if (BLOCK_COMMENTS.has(lang)) code = code.replace(/\/\*[\s\S]*?\*\//g, "");
  if (MARKUP_COMMENTS.has(lang)) code = code.replace(/<!--[\s\S]*?-->/g, "");
  const markers = [
    ...(HASH_COMMENTS.has(lang) ? ["#"] : []),
    ...(SLASH_COMMENTS.has(lang) ? ["//"] : []),
    ...(DASH_COMMENTS.has(lang) ? ["--"] : []),
    ...(TEXT_BLOCKS.has(lang) ? ["# "] : []),
  ];
  return lines(stripLineComments(code, markers, quotesFor(lang)));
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
    source.code.forEach((block, i) => {
      const other = translated.code[i];
      if (codeSkeleton(other.lang, other.value) !== codeSkeleton(block.lang, block.value)) {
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
