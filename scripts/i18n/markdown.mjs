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

// mdast-util-to-string without image alt text, as mdast-util-toc reads headings.
const mdastText = node =>
  typeof node.value === "string" && node.type !== "image"
    ? node.value
    : (node.children ?? []).map(mdastText).join("");

/**
 * remark-toc's anchor for each Markdown heading → the id Astro renders for
 * that heading in a translation (raw HTML headings included). remark-toc
 * slugs the Markdown text, raw tags such as <kbd> included; Astro slugs the
 * rendered text. Headings are paired by their source position.
 */
export const tocTargets = body => {
  const mdast = astroMarkdown.runSync(astroMarkdown.parse(body));
  const tocSlugger = new GithubSlugger();
  const tocAt = new Map();
  walk(mdast, node => {
    if (node.type === "heading") {
      tocAt.set(node.position?.start.offset, tocSlugger.slug(mdastText(node)));
    }
  });
  const slugger = new GithubSlugger();
  const targets = new Map();
  walk(toHtml.runSync(mdast), node => {
    if (node.type !== "element" || !/^h[1-6]$/.test(node.tagName)) return;
    const explicit = node.properties?.id;
    const id = typeof explicit === "string" ? explicit : slugger.slug(textOf(node));
    const anchor = node.position && tocAt.get(node.position.start.offset);
    if (anchor !== undefined) targets.set(anchor, id);
  });
  return targets;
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
      facts.code.push({
        lang: (node.lang ?? "").toLowerCase(),
        // The fence line as written: language tag and metadata (title=...).
        fence: `${node.lang ?? ""} ${node.meta ?? ""}`,
        value: node.value,
      });
    } else if (node.type === "inlineCode") facts.inline.push(node.value);
    else if (node.type === "heading") facts.headings.push(node.depth);
    else if (node.type === "text") facts.textLength += node.value.length;
  });
  // Every rendered <code>/<pre> text but Markdown inline code (compared on
  // its own, as a set), recognized by its source position: fenced blocks
  // match one to one, and raw HTML samples count whatever their text.
  const inlineCodeAt = new Set();
  walk(tree, node => {
    if (node.type === "inlineCode") inlineCodeAt.add(node.position?.start.offset);
  });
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
      if (!inlineCodeAt.has(node.position?.start.offset)) facts.rawCode.push(text);
    }
    const properties = node.properties ?? {};
    facts.elements.push({
      tag: node.tagName,
      props: Object.keys(properties)
        .map(name => name.toLowerCase())
        .sort(),
    });
    // URL attributes of one element in a fixed order: elements keep their
    // order, their attributes may come in any.
    const urlProps = Object.entries(properties)
      .filter(([name]) => URL_PROPS.has(name.toLowerCase()))
      .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()));
    for (const [name, value] of urlProps) {
      for (const url of [value].flat()) {
        facts.urls.push({ where: `${node.tagName}.${name.toLowerCase()}`, url: String(url).trim() });
      }
    }
  });
  return facts;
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
    // Code is never translated: every block, comments included, is the source's.
    const same = (a, b) => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
    source.code.forEach((block, i) => {
      const other = translated.code[i];
      if (other.fence !== block.fence || !same(other.value, block.value)) {
        errors.add(`code block ${i + 1} differs from the source (code must be copied exactly)`);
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

  // Every link and image keeps its element, attribute and place in the
  // sequence of links. In-page anchors too: the build maps them to the
  // translated headings.
  const keyed = (facts, strip) =>
    facts.urls.map(({ where, url }) => `${where} ${strip ? stripLocale(url, locale) : url}`);
  const translatedLinks = keyed(translated, true);
  const sourceLinks = keyed(source, false);
  const added = missingFrom(translatedLinks, sourceLinks);
  const dropped = missingFrom(sourceLinks, translatedLinks);
  for (const item of added) errors.add(`link not in the source: ${item.slice(0, 140)}`);
  for (const item of dropped) errors.add(`link dropped from the source: ${item.slice(0, 140)}`);
  if (!added.length && !dropped.length) {
    const at = sourceLinks.findIndex((item, i) => item !== translatedLinks[i]);
    if (at !== -1) {
      errors.add(`links are in a different order than in the source (at ${sourceLinks[at].slice(0, 120)})`);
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
