// Checks a translated Markdown body against its English source on the same
// trees Astro renders (remark-parse + remark-gfm → remark-rehype → rehype-raw),
// so what is validated is exactly what gets published: no regex guesses about
// where code, HTML or links start and end.
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";

const markdown = unified().use(remarkParse).use(remarkGfm);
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
    else if (node.type === "image") facts.images.push(node.url);
    else if (node.type === "text") facts.textLength += node.value.length;
  });
  walk(toHtml.runSync(tree), node => {
    if (node.type === "raw") facts.elements.push({ tag: "#raw", props: [] });
    if (node.type !== "element") return;
    const properties = node.properties ?? {};
    facts.elements.push({
      tag: node.tagName,
      props: Object.keys(properties)
        .map(name => name.toLowerCase())
        .sort(),
    });
    for (const [name, value] of Object.entries(properties)) {
      if (URL_PROPS.has(name.toLowerCase())) {
        facts.urls.push(...[value].flat().map(v => String(v).trim()));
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

/**
 * A code block without what translators may translate: comments of its
 * language and Python docstrings. Indentation and every other character must
 * match the source; blocks in unknown languages must match exactly (except
 * blank lines and trailing spaces).
 */
export const codeSkeleton = (lang, value) => {
  let code = value.replace(/\r\n/g, "\n");
  if (PYTHON.has(lang)) {
    // Statement-level triple-quoted strings (docstrings), not assigned data.
    code = code.replace(/^([ \t]*)("""|''')[\s\S]*?\2/gm, '$1""');
  }
  if (BLOCK_COMMENTS.has(lang)) code = code.replace(/\/\*[\s\S]*?\*\//g, "");
  if (MARKUP_COMMENTS.has(lang)) code = code.replace(/<!--[\s\S]*?-->/g, "");
  const markers = [
    ...(HASH_COMMENTS.has(lang) ? ["#(?!!)"] : []),
    ...(SLASH_COMMENTS.has(lang) ? ["//"] : []),
    ...(DASH_COMMENTS.has(lang) ? ["--"] : []),
    ...(TEXT_BLOCKS.has(lang) ? ["# "] : []),
  ].map(marker => new RegExp(`(^|\\s)${marker}.*$`));
  return code
    .split("\n")
    .map(line => markers.reduce((text, re) => text.replace(re, ""), line).trimEnd())
    .filter(line => line.trim() !== "")
    .join("\n");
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
  for (const code of new Set(translated.inline)) {
    if (!sourceInline.has(code)) errors.add(`inline code not in the source: ${code.slice(0, 80)}`);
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

  const sourceUrls = new Set(source.urls);
  const keptUrls = new Set(translated.urls.map(url => stripLocale(url, locale)));
  for (const url of new Set(translated.urls)) {
    if (url.startsWith("#")) continue; // in-page anchors follow translated headings
    if (!sourceUrls.has(stripLocale(url, locale))) {
      errors.add(`link not in the source: ${url.slice(0, 120)}`);
    }
  }
  for (const url of sourceUrls) {
    if (!url.startsWith("#") && !keptUrls.has(url)) {
      errors.add(`link dropped from the source: ${url.slice(0, 120)}`);
    }
  }

  if (
    source.textLength > 300 &&
    translated.textLength < source.textLength * MIN_LENGTH_RATIO
  ) {
    errors.add("translation is too short compared with the source");
  }
  return [...errors];
};
