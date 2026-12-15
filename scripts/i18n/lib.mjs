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
import { validateBody } from "./markdown.mjs";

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
  const segments = relPath.replace(/\.md$/, "").split("/");
  // Astro drops a trailing "index": guides/index.md has the id "guides".
  if (segments.length > 1 && segments.at(-1) === "index") segments.pop();
  return segments.map(segment => githubSlug(segment)).join("/");
};

export const targetPath = (kind, id, locale) => {
  if (kind === "ui") return `${UI_DIR}/${locale}.json`;
  if (kind === "page") return `${PAGES_DIR}/${locale}/${id}.md`;
  return `${BLOG_DIR}/${locale}/${id}.md`;
};

const readText = path => readFileSync(path, "utf8");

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

/** English Markdown under dir, subfolders included, minus the locale folders. */
const markdownSources = (root, dir, kind, localeDirs) =>
  listMarkdownDeep(join(root, dir))
    .filter(name => !localeDirs.includes(name.split("/")[0]))
    .map(name => {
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

/** Codes of the translated locales (src/i18n/locales.json), or []. */
const translatedLocales = root => {
  const path = join(root, "src/i18n/locales.json");
  if (!existsSync(path)) return [];
  const { defaultLocale, locales } = JSON.parse(readText(path));
  return Object.keys(locales).filter(code => code !== defaultLocale);
};

/** Every English source that has translations: UI dictionary, pages, posts. */
export const listSources = (root, localeDirs = translatedLocales(root)) => {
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
    ...markdownSources(root, PAGES_DIR, "page", localeDirs),
    ...markdownSources(root, BLOG_DIR, "post", localeDirs),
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

/** Locale settings from src/i18n/locales.json, or {}. */
const localeSettings = root => {
  const path = join(root, "src/i18n/locales.json");
  return existsSync(path) ? JSON.parse(readText(path)).locales ?? {} : {};
};

/**
 * True when a published translation no longer passes the current validation,
 * for example one made before code had to be copied exactly. Its source is
 * unchanged, so only this check sends it back to the translator.
 */
const failsValidation = (root, source, target, locale, settings) => {
  try {
    const content = readText(join(root, target));
    if (
      source.kind !== "ui" &&
      parseFrontmatter(content).data.translationOf !== source.id
    ) {
      return true;
    }
    const errors = validateTranslation(
      { kind: source.kind, locale },
      content,
      readText(join(root, source.path)),
      { tocHeading: settings[locale]?.tocHeading, stamped: true }
    );
    return errors.length > 0;
  } catch {
    return true;
  }
};

/**
 * Translations to (re)generate and translations to delete.
 * Pending: missing target, stale sourceHash, or a target that fails the
 * current validation; drafts never; ui, then pages,
 * then posts newest first, at most `maxPosts` posts per locale.
 * Orphans: locale markdown files whose source is gone or a draft.
 */
export const findWork = ({ root, locales, maxPosts }) => {
  const localeDirs = [...new Set([...translatedLocales(root), ...locales])];
  const sources = listSources(root, localeDirs)
    .filter(source => !source.draft)
    .sort(
      (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.date - a.date
    );

  const settings = localeSettings(root);
  const pending = [];
  for (const locale of locales) {
    let posts = 0;
    for (const source of sources) {
      const target = targetPath(source.kind, source.id, locale);
      // Past the post cap nothing more is queued, so skip the checks.
      if (source.kind === "post" && posts >= maxPosts) continue;
      if (
        readTargetHash(root, source.kind, target) === source.hash &&
        !failsValidation(root, source, target, locale, settings)
      ) {
        continue;
      }
      if (source.kind === "post") posts++;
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

const placeholders = text =>
  [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");

const parseMarkdown = text => {
  const parsed = parseFrontmatter(text);
  return { data: parsed.data, body: parsed.content };
};

const validateMarkdown = (
  content,
  sourceContent,
  { tocHeading, locale, stamped = false } = {}
) => {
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
    if (stamped && STAMP_KEYS.includes(field)) continue;
    if (field === "slug") errors.push("slug must not be set in a translation");
    else if (!(field in source.data)) errors.push(`${field} is not in the source`);
  }
  for (const field of Object.keys(source.data)) {
    if (TRANSLATED_FIELDS.includes(field) || field === "slug") continue;
    // Stamping overwrites these, so the source's values are never kept.
    if (STAMP_KEYS.includes(field)) continue;
    if (normalize(data[field]) !== normalize(source.data[field])) {
      errors.push(`${field} must be copied unchanged from the source`);
    }
  }
  if (translated.body.trim() === "") errors.push("body is empty");

  if (tocHeading && TOC_SOURCE.test(source.body)) {
    const heading = new RegExp(
      `^##\\s+${tocHeading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`,
      "m"
    );
    if (!heading.test(translated.body)) {
      errors.push(`table of contents heading must be "## ${tocHeading}"`);
    }
  }
  errors.push(...validateBody(translated.body, source.body, locale));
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
// Top-level keys only: indented lines belong to multiline values.
const STAMP_LINE = new RegExp(`^["']?(${STAMP_KEYS.join("|")})["']?\\s*:`);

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

/** The stamped file must parse, carry exactly these stamps and nothing else changed. */
const assertStampedIntact = (item, before, after, meta) => {
  const strip = (data, keys) =>
    Object.fromEntries(Object.entries(data).filter(([k]) => !keys.includes(k)));
  if (item.kind === "ui") {
    const out = JSON.parse(after);
    const ok =
      out._sourceHash === meta.sourceHash &&
      out._translatedAt === meta.translatedAt &&
      normalize(strip(out, ["_sourceHash", "_translatedAt"])) ===
        normalize(strip(JSON.parse(before), ["_sourceHash", "_translatedAt"]));
    if (!ok) throw new Error("stamping changed the dictionary");
    return;
  }
  const out = parseFrontmatter(after);
  const original = parseFrontmatter(before);
  const ok =
    STAMP_KEYS.every(key => out.data[key] === meta[key]) &&
    normalize(strip(out.data, STAMP_KEYS)) === normalize(strip(original.data, STAMP_KEYS)) &&
    out.content === original.content;
  if (!ok) throw new Error("stamping changed the translation");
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
      assertStampedIntact(item, content, out, meta);
      mkdirSync(dirname(join(root, target)), { recursive: true });
      writeFileSync(join(root, target), out);
      result.stamped.push(target);
    } catch (error) {
      result.rejected.push({ target, reason: error.message });
    }
  }
  return result;
};
