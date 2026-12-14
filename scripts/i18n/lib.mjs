// Translation bookkeeping shared by stale.mjs, stamp.mjs and render-prompt.mjs.
// Pure Node (no Astro): English sources are hashed, and every translation
// records the hash of the source it was made from.
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import matter from "gray-matter";
import { slug as githubSlug } from "github-slugger";

export const BLOG_DIR = "src/content/blog";
export const PAGES_DIR = "src/content/pages";
export const UI_DIR = "src/i18n/ui";

// gray-matter evaluates JavaScript for "---js" frontmatter; translations are
// untrusted, so only plain "---" YAML is ever parsed.
const refuseEngine = () => {
  throw new Error("only YAML frontmatter is allowed");
};
const YAML_ONLY = {
  language: "yaml",
  engines: {
    js: refuseEngine,
    javascript: refuseEngine,
    coffee: refuseEngine,
    coffeescript: refuseEngine,
    cson: refuseEngine,
  },
};

/** Frontmatter and body of a Markdown file; rejects non-YAML frontmatter. */
export const parseFrontmatter = text => {
  const input = `${text}`; // a fresh string: gray-matter caches by input
  if (/^\uFEFF?---[^-\r\n]/.test(input)) {
    throw new Error("frontmatter must open with a plain --- line");
  }
  return matter(input, YAML_ONLY);
};

/** sha256 hex of a text, ignoring CRLF/LF differences between checkouts. */
export const sha256 = text =>
  createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");

/** Entry id as Astro's glob loader computes it: frontmatter slug, else slugified path. */
export const englishPostId = (relPath, data) => {
  if (data?.slug) return String(data.slug);
  return relPath
    .replace(/\.md$/, "")
    .split("/")
    .map(segment => githubSlug(segment))
    .join("/");
};

export const targetPath = (kind, id, locale) => {
  if (kind === "ui") return `${UI_DIR}/${locale}.json`;
  if (kind === "page") return `${PAGES_DIR}/${locale}/${id}.md`;
  return `${BLOG_DIR}/${locale}/${id}.md`;
};

const readText = path => readFileSync(path, "utf8");

const listMarkdown = dir =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith(".md"))
        .map(entry => entry.name)
    : [];

/** Markdown files under dir and its subfolders, as paths relative to dir. */
const listMarkdownDeep = (dir, prefix = "") =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.isDirectory()) {
          return listMarkdownDeep(join(dir, entry.name), `${prefix}${entry.name}/`);
        }
        return entry.isFile() && entry.name.endsWith(".md")
          ? [`${prefix}${entry.name}`]
          : [];
      })
    : [];

const markdownSources = (root, dir, kind) =>
  listMarkdown(join(root, dir)).map(name => {
    const text = readText(join(root, dir, name));
    const { data } = parseFrontmatter(text);
    return {
      kind,
      id: englishPostId(name, data),
      path: `${dir}/${name}`,
      draft: data.draft === true,
      hash: sha256(text),
      date: data.pubDatetime ? new Date(data.pubDatetime).getTime() : 0,
    };
  });

/** Every English source that has translations: UI dictionary, pages, posts. */
export const listSources = root => {
  const sources = [];
  const uiPath = `${UI_DIR}/en.json`;
  if (existsSync(join(root, uiPath))) {
    sources.push({
      kind: "ui",
      id: "ui",
      path: uiPath,
      draft: false,
      hash: sha256(readText(join(root, uiPath))),
      date: 0,
    });
  }
  return [
    ...sources,
    ...markdownSources(root, PAGES_DIR, "page"),
    ...markdownSources(root, BLOG_DIR, "post"),
  ];
};

/** The source hash recorded in an existing translation, or null. */
export const readTargetHash = (root, kind, target) => {
  const path = join(root, target);
  if (!existsSync(path)) return null;
  try {
    if (kind === "ui") return JSON.parse(readText(path))._sourceHash ?? null;
    return parseFrontmatter(readText(path)).data.sourceHash ?? null;
  } catch {
    return null; // unreadable translations are simply redone
  }
};

const KIND_ORDER = { ui: 0, page: 1, post: 2 };

/**
 * Translations to (re)generate and translations to delete.
 * Pending: missing target or stale sourceHash; drafts never; ui, then pages,
 * then posts newest first, at most `maxPosts` posts per locale.
 * Orphans: locale markdown files whose source is gone or a draft.
 */
export const findWork = ({ root, locales, maxPosts }) => {
  const sources = listSources(root)
    .filter(source => !source.draft)
    .sort(
      (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.date - a.date
    );

  const pending = [];
  for (const locale of locales) {
    let posts = 0;
    for (const source of sources) {
      const target = targetPath(source.kind, source.id, locale);
      if (readTargetHash(root, source.kind, target) === source.hash) continue;
      if (source.kind === "post" && posts++ >= maxPosts) continue;
      pending.push({
        locale,
        kind: source.kind,
        id: source.id,
        source: source.path,
        target,
        hash: source.hash,
      });
    }
  }

  const live = new Set(sources.map(s => `${s.kind}:${s.id}`));
  const orphans = [];
  for (const locale of locales) {
    for (const [kind, dir] of [
      ["page", PAGES_DIR],
      ["post", BLOG_DIR],
    ]) {
      for (const name of listMarkdownDeep(join(root, dir, locale))) {
        if (!live.has(`${kind}:${name.replace(/\.md$/, "")}`)) {
          orphans.push(`${dir}/${locale}/${name}`);
        }
      }
    }
  }

  return { pending, orphans };
};

// ---------- validation and stamping ----------

// Frontmatter fields the translator writes; every other field is copied.
const TRANSLATED_FIELDS = ["title", "description"];
const TOC_SOURCE = /^##\s+table of contents\s*$/im;

const normalize = value =>
  JSON.stringify(value instanceof Date ? value.toISOString() : value ?? null);

const fences = text =>
  [...text.replace(/\r\n/g, "\n").matchAll(/^\s*```(\S*)/gm)].map(m => m[1]);

const placeholders = text =>
  [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");

const parseMarkdown = text => {
  const parsed = parseFrontmatter(text);
  return { data: parsed.data, body: parsed.content };
};

/** Markdown prose without fenced code blocks and inline code spans. */
const prose = body =>
  body
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm, "")
    .replace(/(`+)[^`]*?\1/g, "");

const AUTOLINK = /<([a-z][a-z0-9+.-]*:[^>\s]*)>/gi;
const TAG = /<\/?([a-z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/gi;
const ATTR = /([^\s=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
const URL_ATTRS = new Set(["href", "src", "srcset", "action", "formaction", "poster", "data", "cite"]);

const unquote = value => (value ?? "").replace(/^["']|["']$/g, "");
const trimUrl = url => url.replace(/[.,;:!?'"*_~]+$/, "");

/** HTML tags (name + attribute names) and every URL a Markdown body links to. */
const references = body => {
  let text = prose(body);
  const urls = [];
  text = text.replace(AUTOLINK, (_, url) => {
    urls.push(url);
    return " ";
  });
  const tags = [];
  for (const [, name, attrs] of text.matchAll(TAG)) {
    const names = [];
    for (const [, attr, value] of attrs.matchAll(ATTR)) {
      names.push(attr.toLowerCase());
      if (URL_ATTRS.has(attr.toLowerCase())) urls.push(unquote(value));
    }
    tags.push(`${name.toLowerCase()}[${names.sort().join(",")}]`);
  }
  for (const [, url] of text.matchAll(/\]\(\s*<?([^)\s>]+)/g)) urls.push(url);
  for (const [, url] of text.matchAll(/^[ \t]*\[[^\]]+\]:\s*<?([^\s>]+)/gm)) {
    urls.push(url);
  }
  for (const [url] of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>()[\]]+/gi)) {
    urls.push(trimUrl(url));
  }
  return { tags, urls: urls.map(url => url.trim()).filter(Boolean) };
};

const CODE_BLOCK = /^[ \t]*(```|~~~)[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm;

/**
 * Code of a fenced block without what translators may translate: comments and
 * Python docstrings. Everything else must be byte-for-byte the source's.
 */
const codeSkeleton = code =>
  code
    .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .map(line => line.replace(/(^|\s)(#|\/\/|--)(?!!).*$/, "").trim())
    .filter(Boolean)
    .join("\n");

const codeBlocks = body =>
  [...body.replace(/\r\n/g, "\n").matchAll(CODE_BLOCK)].map(m => codeSkeleton(m[2]));

const headingLevels = body =>
  [...prose(body).matchAll(/^(#{1,6})\s/gm)].map(m => m[1].length).join(",");

const images = body =>
  [...prose(body).matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)].map(m => m[1]).sort().join(" ");

const MIN_LENGTH_RATIO = 0.6;

/** Missing or changed content: code, headings, images, links, length. */
const validateStructure = (body, sourceBody, locale) => {
  const errors = [];
  const source = codeBlocks(sourceBody);
  const translated = codeBlocks(body);
  if (source.length === translated.length) {
    source.forEach((code, i) => {
      if (translated[i] !== code) {
        errors.push(`code block ${i + 1} differs from the source (only comments may change)`);
      }
    });
  }
  if (headingLevels(body) !== headingLevels(sourceBody)) {
    errors.push("headings differ from the source (count or levels)");
  }
  if (images(body) !== images(sourceBody)) errors.push("images differ from the source");
  const kept = new Set(references(body).urls.map(u => trimUrl(stripLocale(u, locale))));
  for (const url of new Set(references(sourceBody).urls.map(trimUrl))) {
    if (!url.startsWith("#") && !kept.has(url)) {
      errors.push(`link dropped from the source: ${url.slice(0, 120)}`);
    }
  }
  const sourceLength = prose(sourceBody).trim().length;
  if (sourceLength > 300 && prose(body).trim().length < sourceLength * MIN_LENGTH_RATIO) {
    errors.push("translation is too short compared with the source");
  }
  return errors;
};

/** A translated internal link may carry the locale prefix of its translation. */
const stripLocale = (url, locale) =>
  locale && (url === `/${locale}` || url.startsWith(`/${locale}/`))
    ? url.slice(locale.length + 1) || "/"
    : url;

const validateReferences = (body, sourceBody, locale) => {
  const source = references(sourceBody);
  const translated = references(body);
  const errors = [];
  const sourceTags = new Set(source.tags);
  for (const tag of new Set(translated.tags)) {
    if (!sourceTags.has(tag)) errors.push(`HTML not in the source: <${tag}>`);
  }
  const sourceUrls = new Set(source.urls.map(trimUrl));
  for (const url of new Set(translated.urls)) {
    if (url.startsWith("#")) continue; // in-page anchors follow translated headings
    if (!sourceUrls.has(trimUrl(stripLocale(url, locale)))) {
      errors.push(`link not in the source: ${url.slice(0, 120)}`);
    }
  }
  return errors;
};

const validateMarkdown = (content, sourceContent, { tocHeading, locale } = {}) => {
  let translated;
  try {
    translated = parseMarkdown(content);
  } catch (error) {
    return [`frontmatter is not valid YAML: ${error.message.split("\n")[0]}`];
  }
  const source = parseMarkdown(sourceContent);
  const errors = [];
  const { data } = translated;

  // title is always required; description only when the source has one.
  for (const field of TRANSLATED_FIELDS) {
    if (field === "description" && !("description" in source.data)) continue;
    if (typeof data[field] !== "string" || data[field].trim() === "") {
      errors.push(`${field} must be a non-empty string`);
    } else if (HTML_IN_TEXT.test(data[field])) {
      errors.push(`${field} must not contain HTML`);
    }
  }
  for (const field of Object.keys(data)) {
    if (field === "slug") errors.push("slug must not be set in a translation");
    else if (!(field in source.data)) errors.push(`${field} is not in the source`);
  }
  for (const field of Object.keys(source.data)) {
    if (TRANSLATED_FIELDS.includes(field) || field === "slug") continue;
    if (normalize(data[field]) !== normalize(source.data[field])) {
      errors.push(`${field} must be copied unchanged from the source`);
    }
  }
  if (translated.body.trim() === "") errors.push("body is empty");

  const expected = fences(source.body).join("|");
  if (fences(translated.body).join("|") !== expected) {
    errors.push("code blocks differ from the source (count or languages)");
  }
  if (tocHeading && TOC_SOURCE.test(source.body)) {
    const heading = new RegExp(
      `^##\\s+${tocHeading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`,
      "m"
    );
    if (!heading.test(translated.body)) {
      errors.push(`table of contents heading must be "## ${tocHeading}"`);
    }
  }
  errors.push(...validateReferences(translated.body, source.body, locale));
  errors.push(...validateStructure(translated.body, source.body, locale));
  return errors;
};

const visibleKeys = dict => Object.keys(dict).filter(k => !k.startsWith("_"));
const isPlainObject = value =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const HTML_IN_TEXT = /<[a-z!/?]/i;

const validateJson = (content, sourceContent) => {
  let dict;
  try {
    dict = JSON.parse(content);
  } catch (error) {
    return [`not valid JSON: ${error.message}`];
  }
  if (!isPlainObject(dict)) return ["must be a JSON object"];
  const source = JSON.parse(sourceContent);
  if (!isPlainObject(source)) return ["source is not a JSON object"];
  const errors = [];
  for (const key of visibleKeys(source)) {
    if (!(key in dict)) {
      errors.push(`missing key ${key}`);
    } else if (typeof dict[key] !== "string") {
      errors.push(`${key} must be a string`);
    } else if (placeholders(dict[key]) !== placeholders(source[key])) {
      errors.push(`${key} must keep the placeholders of the source`);
    } else if (HTML_IN_TEXT.test(dict[key]) && !HTML_IN_TEXT.test(source[key])) {
      errors.push(`${key} must not contain HTML`);
    }
  }
  for (const key of visibleKeys(dict)) {
    if (!(key in source)) errors.push(`unknown key ${key}`);
  }
  return errors;
};

/** Problems that make a generated translation unusable; [] when valid. */
export const validateTranslation = (item, content, sourceContent, options) =>
  item.kind === "ui"
    ? validateJson(content, sourceContent)
    : validateMarkdown(content, sourceContent, {
        locale: item.locale,
        ...options,
      });

const STAMP_KEYS = ["translationOf", "sourceHash", "translatedAt"];
const STAMP_LINE = new RegExp(`^\\s*["']?(${STAMP_KEYS.join("|")})["']?\\s*:`);

/** Writes translationOf/sourceHash/translatedAt at the end of the frontmatter. */
export const stampMarkdown = (content, meta) => {
  const text = content.replace(/\r\n/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) throw new Error("translation has no frontmatter");
  const kept = match[1]
    .split("\n")
    .filter(line => !STAMP_LINE.test(line));
  const added = STAMP_KEYS.map(key => `${key}: ${JSON.stringify(meta[key])}`);
  return `---\n${[...kept, ...added].join("\n")}\n---\n${text.slice(match[0].length)}`;
};

/** Adds _sourceHash and _translatedAt to a UI dictionary. */
export const stampJson = (content, meta) => {
  const dict = JSON.parse(content);
  const out = {};
  for (const key of visibleKeys(dict)) out[key] = dict[key];
  out._sourceHash = meta.sourceHash;
  out._translatedAt = meta.translatedAt;
  return `${JSON.stringify(out, null, 2)}\n`;
};

/**
 * Moves translated files from the staging folder into the repository.
 * Only the targets of `pending` are read. A target is written only when its
 * source is unchanged since detection (same hash) and the staged file passes
 * validation; otherwise the published translation, if any, stays as it is
 * and keeps its old sourceHash, so the next run retries it.
 */
export const applyTranslations = ({
  root,
  pending,
  stagedDir,
  locales,
  translatedAt,
}) => {
  const result = { stamped: [], rejected: [], missing: [], skipped: [] };
  for (const item of pending) {
    const { target } = item;
    try {
      if (
        target !== targetPath(item.kind, item.id, item.locale) ||
        target.split("/").includes("..")
      ) {
        result.rejected.push({ target, reason: "unexpected target path" });
        continue;
      }
      const sourcePath = join(root, item.source);
      if (!existsSync(sourcePath)) {
        result.skipped.push({ target, reason: "source was deleted" });
        continue;
      }
      const sourceContent = readText(sourcePath);
      if (sha256(sourceContent) !== item.hash) {
        result.skipped.push({ target, reason: "source changed after detection" });
        continue;
      }
      const staged = join(stagedDir, target);
      if (!existsSync(staged)) {
        result.missing.push({ target, reason: "not generated" });
        continue;
      }
      const content = readText(staged);
      const errors = validateTranslation(item, content, sourceContent, {
        tocHeading: locales[item.locale]?.tocHeading,
      });
      if (errors.length > 0) {
        result.rejected.push({ target, reason: errors.join("; ") });
        continue;
      }
      const meta = { translationOf: item.id, sourceHash: item.hash, translatedAt };
      const out =
        item.kind === "ui" ? stampJson(content, meta) : stampMarkdown(content, meta);
      // The stamped file must still parse and carry exactly these stamps.
      const stamped =
        item.kind === "ui" ? JSON.parse(out) : parseFrontmatter(out).data;
      const hash = item.kind === "ui" ? stamped._sourceHash : stamped.sourceHash;
      if (hash !== item.hash || (item.kind !== "ui" && stamped.translationOf !== item.id)) {
        throw new Error("stamped frontmatter is not valid");
      }
      mkdirSync(dirname(join(root, target)), { recursive: true });
      writeFileSync(join(root, target), out);
      result.stamped.push(target);
    } catch (error) {
      result.rejected.push({ target, reason: error.message });
    }
  }
  return result;
};
