// Internal links inside translated posts and pages. The English source is the
// reference: a link to another post points to its translation only when that
// translation is published, otherwise to the English post (never to a 404).
// Plain JS so astro.config.ts and the node:test suite can both import it.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import rehypeRaw from "rehype-raw";
import {
  parseFrontmatter,
  sha256,
  targetPath,
} from "../../scripts/i18n/lib.mjs";
import {
  explicitAnchors,
  headingIds,
  tocAnchors,
} from "../../scripts/i18n/markdown.mjs";

const LOCALIZED_ROUTES = /^\/(posts|tags|archives|search|about)(\/|$)/;

/**
 * The href a page in `locale` should use for `href`. `hasPost(slug)` tells
 * whether post `slug` is published in `locale`; `hasTag(tag)` whether the
 * tag has a page in `locale`.
 */
/** decodeURIComponent, or null for a malformed escape. */
const safeDecode = text => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

export const localizeHref = (href, locale, hasPost, hasTag = () => true) => {
  if (
    typeof href !== "string" ||
    !href.startsWith("/") ||
    href.startsWith("//")
  ) {
    return href;
  }
  const [, rawPath, rest] = href.match(/^([^?#]*)(.*)$/);
  const prefix = `/${locale}`;
  const path =
    rawPath === prefix || rawPath.startsWith(`${prefix}/`)
      ? rawPath.slice(prefix.length) || "/"
      : rawPath;
  if (path === "/") return `${prefix}/${rest}`;
  if (!LOCALIZED_ROUTES.test(path)) return href;
  const english = `${path}${rest}`;
  const post = path.match(/^\/posts\/(.+?)\/?$/);
  if (post) {
    // Listing pages differ per locale: keep the English one.
    if (/^\d+$/.test(post[1])) return english;
    if (!hasPost(safeDecode(post[1]))) return english;
  }
  // A tag page exists per locale, its later pages may not: keep those English.
  if (/^\/tags\/[^/]+\/.+/.test(path)) return english;
  const tag = path.match(/^\/tags\/([^/]+)\/?$/);
  if (tag) {
    const name = safeDecode(tag[1]);
    if (name === null || !hasTag(name)) return english;
  }
  return `${prefix}${path}${rest}`;
};

// ---------- sanitizing (defense in depth; validation already rejects these) ----------

const ACTIVE_ELEMENTS = new Set([
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "base",
  "meta",
  "link",
  "style",
  "template",
  "portal",
]);
const URL_PROPS = new Set([
  "href",
  "src",
  "srcset",
  "action",
  "formaction",
  "poster",
  "data",
  "xlinkhref",
  "background",
]);
const UNSAFE_URL = /^\s*(javascript|vbscript|data):/i;

/** Removes active elements, event handlers and script URLs from a hast tree. */
const sanitize = node => {
  if (!node.children) return;
  node.children = node.children.filter(
    child => !(child.type === "element" && ACTIVE_ELEMENTS.has(child.tagName))
  );
  for (const child of node.children) {
    if (child.type === "element" && child.properties) {
      for (const [name, value] of Object.entries(child.properties)) {
        const key = name.toLowerCase();
        if (key.startsWith("on")) delete child.properties[name];
        else if (
          URL_PROPS.has(key) &&
          [value].flat().some(v => UNSAFE_URL.test(String(v)))
        ) {
          child.properties[name] = "#";
        }
      }
    }
    sanitize(child);
  }
};

const walk = (node, visit) => {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
};

/**
 * Rehype plugin for Markdown files under src/content/{blog,pages}/<locale>/
 * (English files are left untouched): sanitizes the generated HTML and
 * localizes internal links. `isPublished(slug)` tells whether the English
 * post is published; `localeTags[locale]` lists the tag slugs with a page in
 * that locale (all tags when absent). `englishSource(kind, id)` gives the
 * English file of a post or page: fragment links (`#heading`) to a
 * translated page then point to its translated heading, the one in the same
 * position (validation keeps the headings of a translation in step).
 *
 * @param {{
 *   root: string,
 *   locales: string[],
 *   isPublished?: (slug: string) => boolean,
 *   localeTags?: Record<string, Set<string>>,
 *   englishSource?: (kind: "post" | "page", id: string) => string | undefined,
 * }} options
 */
export const rehypeLocalizeLinks = ({
  root,
  locales,
  isPublished = () => true,
  localeTags = {},
  englishSource = () => undefined,
}) => {
  // One record per file, refreshed when its size or mtime changes.
  const cache = new Map();
  const readMarkdown = (path, translated) => {
    try {
      const stat = path ? statSync(path) : null;
      if (!stat?.isFile()) return null;
      const cached = cache.get(path);
      if (cached?.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cached.value;
      }
      const text = readFileSync(path, "utf8");
      const { data, content } = parseFrontmatter(text);
      // Ids as rendered: translations get ids for raw HTML headings too.
      const headings = headingIds(content, { rawHtml: translated });
      // Every anchor of the page: heading ids and explicit id/name attributes.
      const anchors = new Set([...headings, ...explicitAnchors(content)]);
      // Table of contents anchor → rendered heading id (they differ for
      // headings with inline HTML), when every heading lines up.
      const toc = tocAnchors(content);
      const tocMap =
        toc.length === headings.length
          ? new Map(toc.map((anchor, i) => [anchor, headings[i]]))
          : new Map();
      const value = { data, hash: sha256(text), headings, anchors, tocMap };
      cache.set(path, { mtimeMs: stat.mtimeMs, size: stat.size, value });
      return value;
    } catch {
      return null; // unreadable or malformed: links keep their anchors
    }
  };
  /**
   * The English and translated headings of one page, and English heading
   * id → translated heading id when the translation was made from the
   * current English source (its headings were validated against exactly
   * these); `map` is null otherwise.
   */
  const pageHeadings = (kind, id, locale) => {
    const english = readMarkdown(englishSource(kind, id), false);
    const translated = readMarkdown(
      join(root, targetPath(kind, id, locale)),
      true
    );
    const verified =
      english &&
      translated &&
      translated.data.sourceHash === english.hash &&
      english.headings.length === translated.headings.length;
    return {
      toc: translated?.tocMap ?? new Map(),
      english: english?.anchors ?? new Set(),
      translated: translated?.anchors ?? new Set(),
      map: verified
        ? new Map(
            english.headings.map((anchor, i) => [
              anchor,
              translated.headings[i],
            ])
          )
        : null,
    };
  };
  /**
   * `href`, a link with a fragment to the translated page `kind`/`id`.
   * Generated links (the table of contents, built from the translated
   * headings) are right, except for headings with inline HTML, whose
   * rendered id they are pointed at. Authored links were copied from the English
   * source and carry its anchors: they are pointed at the translated heading
   * in the same position, or, when the translation cannot be matched to its
   * current English source, at `englishHref`, the English page that has the
   * anchor.
   */
  const localizeFragment = (
    href,
    { kind, id, locale, englishHref, authored }
  ) => {
    const hash = href.indexOf("#");
    const anchor = safeDecode(href.slice(hash + 1));
    if (anchor === null) return href;
    const headings = pageHeadings(kind, id, locale);
    if (!authored) {
      // A table of contents link: right, unless its heading holds inline HTML.
      if (headings.translated.has(anchor)) return href;
      const rendered = headings.toc.get(anchor);
      return rendered ? `${href.slice(0, hash)}#${rendered}` : href;
    }
    if (headings.map) {
      const translated = headings.map.get(anchor);
      return translated ? `${href.slice(0, hash)}#${translated}` : href;
    }
    return englishHref && headings.english.has(anchor) ? englishHref : href;
  };
  return () => (tree, file) => {
    const path = String(file?.path ?? file?.history?.[0] ?? "").replace(
      /\\/g,
      "/"
    );
    const match = path.match(
      /\/src\/content\/(blog|pages)\/([^/]+)\/(.+)\.md$/
    );
    if (!match || !locales.includes(match[2])) return;
    const locale = match[2];
    const kind = match[1] === "blog" ? "post" : "page";
    // Stamped translations name their English page; without it, no mapping.
    const id = file?.data?.astro?.frontmatter?.translationOf;
    // Raw HTML (also what remark plugins such as remark-collapse emit) is
    // parsed into elements first, as the browser would, then sanitized.
    tree = rehypeRaw()(tree, file) ?? tree;
    sanitize(tree);
    const hasPost = slug => {
      if (slug === null || !isPublished(slug)) return false;
      try {
        return statSync(
          join(root, "src/content/blog", locale, `${slug}.md`)
        ).isFile();
      } catch {
        return false;
      }
    };
    // English URL of this page, for its own unverifiable #anchors.
    const ownEnglish =
      typeof id !== "string"
        ? null
        : kind === "post"
          ? `/posts/${encodeURI(id)}/`
          : id === "about"
            ? "/about/"
            : null;
    const localizeFragmentHref = (href, authored) => {
      if (!href.includes("#")) return href;
      if (href.startsWith("#")) {
        return typeof id === "string"
          ? localizeFragment(href, {
              kind,
              id,
              locale,
              englishHref: ownEnglish && `${ownEnglish}${href}`,
              authored,
            })
          : href;
      }
      const target = href.match(
        new RegExp(`^/${locale}(/(?:posts/([^?#]+?)|(about))/?)([?#].*)$`)
      );
      if (!target) return href;
      const targetId = target[3] ?? safeDecode(target[2]);
      if (targetId === null) return href;
      // The English page: the same path without the locale, query and hash.
      return localizeFragment(href, {
        kind: target[2] ? "post" : "page",
        id: targetId,
        locale,
        englishHref: `${target[1]}${target[4]}`,
        authored,
      });
    };
    const tags = localeTags[locale];
    const hasTag = tag => !tags || tags.has(tag);
    walk(tree, node => {
      if (node.type === "element" && node.tagName === "a") {
        const href = node.properties?.href;
        if (typeof href === "string") {
          // Links written in the Markdown (or its raw HTML) have a source
          // position; generated ones, such as the table of contents, do not.
          node.properties.href = localizeFragmentHref(
            localizeHref(href, locale, hasPost, hasTag),
            Boolean(node.position)
          );
        }
      }
    });
    return tree;
  };
};
