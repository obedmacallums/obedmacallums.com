// Translation bookkeeping shared by stale.mjs, stamp.mjs and render-prompt.mjs.
// Pure Node (no Astro): English sources are hashed, and every translation
// records the hash of the source it was made from.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import matter from "gray-matter";
import { slug as githubSlug } from "github-slugger";

export const BLOG_DIR = "src/content/blog";
export const PAGES_DIR = "src/content/pages";
export const UI_DIR = "src/i18n/ui";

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

const markdownSources = (root, dir, kind) =>
  listMarkdown(join(root, dir)).map(name => {
    const text = readText(join(root, dir, name));
    const { data } = matter(text);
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
    return matter(readText(path)).data.sourceHash ?? null;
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
      for (const name of listMarkdown(join(root, dir, locale))) {
        if (!live.has(`${kind}:${name.replace(/\.md$/, "")}`)) {
          orphans.push(`${dir}/${locale}/${name}`);
        }
      }
    }
  }

  return { pending, orphans };
};

// ---------- validation and stamping ----------

const COPIED_FIELDS = ["pubDatetime", "modDatetime", "featured", "draft", "tags"];
const TOC_SOURCE = /^##\s+table of contents\s*$/im;

const normalize = value =>
  JSON.stringify(value instanceof Date ? value.toISOString() : value ?? null);

const fences = text =>
  [...text.replace(/\r\n/g, "\n").matchAll(/^\s*```(\S*)/gm)].map(m => m[1]);

const placeholders = text =>
  [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");

const parseMarkdown = text => {
  // gray-matter caches by input; copy the string so a failed parse is retried.
  const parsed = matter(`${text}`, {});
  return { data: parsed.data, body: parsed.content };
};

const validateMarkdown = (content, sourceContent, { tocHeading } = {}) => {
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
  for (const field of ["title", "description"]) {
    if (field === "description" && !("description" in source.data)) continue;
    if (typeof data[field] !== "string" || data[field].trim() === "") {
      errors.push(`${field} must be a non-empty string`);
    }
  }
  if ("slug" in data) errors.push("slug must not be set in a translation");
  for (const field of COPIED_FIELDS) {
    if (field in source.data || field in data) {
      if (normalize(data[field]) !== normalize(source.data[field])) {
        errors.push(`${field} must be copied unchanged from the source`);
      }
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
  return errors;
};

const visibleKeys = dict => Object.keys(dict).filter(k => !k.startsWith("_"));

const validateJson = (content, sourceContent) => {
  let dict;
  try {
    dict = JSON.parse(content);
  } catch (error) {
    return [`not valid JSON: ${error.message}`];
  }
  const source = JSON.parse(sourceContent);
  const errors = [];
  for (const key of visibleKeys(source)) {
    if (!(key in dict)) {
      errors.push(`missing key ${key}`);
    } else if (typeof dict[key] !== "string") {
      errors.push(`${key} must be a string`);
    } else if (placeholders(dict[key]) !== placeholders(source[key])) {
      errors.push(`${key} must keep the placeholders of the source`);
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
    : validateMarkdown(content, sourceContent, options);

const STAMP_KEYS = ["translationOf", "sourceHash", "translatedAt"];

/** Writes translationOf/sourceHash/translatedAt at the end of the frontmatter. */
export const stampMarkdown = (content, meta) => {
  const text = content.replace(/\r\n/g, "\n");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) throw new Error("translation has no frontmatter");
  const kept = match[1]
    .split("\n")
    .filter(line => !STAMP_KEYS.some(key => line.startsWith(`${key}:`)));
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
