// Checks a translated Markdown body against its English source on the same
// trees Astro renders (remark-parse + remark-gfm → remark-rehype → rehype-raw),
// so what is validated is exactly what gets published: no regex guesses about
// where code, HTML or links start and end.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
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

/** Whether a line comment marker at `i` starts a comment (not `a#b`, `https://`). */
const startsComment = (code, i, marker) => {
  if (marker === "#" && code[i + 1] === "!") return false; // shebang
  const previous = i === 0 ? "\n" : code[i - 1];
  if (marker === "//") return !/[\w:/\\]/.test(previous);
  if (marker === "--") return true;
  return /\s/.test(previous); // "#", "# "
};

/**
 * Removes the comments of a language outside its string literals: line
 * comments that start with one of `markers` and `blocks` ([open, close]
 * pairs). Only what a comment took goes: the comment, the spaces before it
 * on its line, and its line when nothing else is left there; a block
 * comment that spans lines leaves one line break. Everything else (blank
 * lines and spaces inside strings, YAML block scalars, shell heredocs) stays
 * exactly as it is.
 */
const stripComments = (code, { markers, blocks, quotes, yaml, shell }) => {
  let out = "";
  let inString = null; // the closing delimiter while inside a string
  let lostComment = false; // the current line had a comment removed
  let literal = null; // {indent} of a YAML block scalar, {end, tabs} of a heredoc
  let i = 0;
  const lineStart = () => out.lastIndexOf("\n") + 1;
  const removeComment = () => {
    out = out.replace(/[ \t]*$/, "");
    lostComment = true;
  };
  const newline = () => {
    const line = out.slice(lineStart());
    if (!inString && yaml && /(?:^|[:?-])\s*[|>][1-9+-]{0,2}\s*$/.test(line)) {
      literal = { indent: line.match(/^ */)[0].length };
    }
    const heredoc = !inString && shell && line.match(/<<(-?)\s*(['"]?)([A-Za-z_]\w*)\2/);
    if (heredoc) literal = { end: heredoc[3], tabs: heredoc[1] === "-" };
    if (lostComment && line.trim() === "") out = out.slice(0, lineStart());
    else out += "\n";
    lostComment = false;
  };
  while (i < code.length) {
    // Lines of a YAML block scalar or a heredoc are text: copied as they are.
    if (literal && (i === 0 || code[i - 1] === "\n")) {
      const end = code.indexOf("\n", i) === -1 ? code.length : code.indexOf("\n", i);
      const line = code.slice(i, end);
      const inside =
        literal.end !== undefined
          ? true
          : line.trim() === "" || line.match(/^ */)[0].length > literal.indent;
      if (inside) {
        if (literal.end !== undefined && (literal.tabs ? line.replace(/^\t+/, "") : line) === literal.end) {
          literal = null;
        }
        out += line;
        i = end;
        if (i < code.length) {
          out += "\n";
          i++;
        }
        continue;
      }
      literal = null;
    }
    const ch = code[i];
    if (inString) {
      if (ch === "\\" && !yaml) {
        out += code.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === inString || (ch === "\n" && inString !== "`")) inString = null;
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
    const block = blocks.find(([open]) => code.startsWith(open, i));
    if (block) {
      const close = code.indexOf(block[1], i + block[0].length);
      const end = close === -1 ? code.length : close + block[1].length;
      const spansLines = code.slice(i, end).includes("\n");
      removeComment();
      if (spansLines) {
        newline();
        lostComment = true;
      }
      i = end;
      continue;
    }
    const marker = markers.find(m => code.startsWith(m, i) && startsComment(code, i, m));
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
 * A code block without what translators may translate: comments of its
 * language and Python docstrings. Everything else must match the source;
 * blocks in unknown languages must match exactly.
 */
export const codeSkeleton = (lang, value) => {
  const code = value.replace(/\r\n/g, "\n");
  if (PYTHON.has(lang)) return pythonSkeletons([code])[0];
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
    yaml: YAML.has(lang),
    shell: SHELL.has(lang),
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
