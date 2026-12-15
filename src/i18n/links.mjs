// Internal links inside translated posts and pages. The English source is the
// reference: a link to another post points to its translation only when that
// translation is published, otherwise to the English post (never to a 404).
// Plain JS so astro.config.ts and the node:test suite can both import it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import rehypeRaw from "rehype-raw";

const LOCALIZED_ROUTES = /^\/(posts|tags|archives|search|about)(\/|$)/;

/**
 * The href a page in `locale` should use for `href`. `hasPost(slug)` tells
 * whether post `slug` is published in `locale`; `hasTag(tag)` whether the
 * tag has a page in `locale`.
 */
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
    if (!hasPost(decodeURIComponent(post[1]))) return english;
  }
  // A tag page exists per locale, its later pages may not: keep those English.
  if (/^\/tags\/[^/]+\/.+/.test(path)) return english;
  const tag = path.match(/^\/tags\/([^/]+)\/?$/);
  if (tag && !hasTag(decodeURIComponent(tag[1]))) return english;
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
 * that locale (all tags when absent).
 *
 * @param {{
 *   root: string,
 *   locales: string[],
 *   isPublished?: (slug: string) => boolean,
 *   localeTags?: Record<string, Set<string>>,
 * }} options
 */
export const rehypeLocalizeLinks =
  ({ root, locales, isPublished = () => true, localeTags = {} }) =>
  () =>
  (tree, file) => {
    const path = String(file?.path ?? file?.history?.[0] ?? "").replace(
      /\\/g,
      "/"
    );
    const match = path.match(/\/src\/content\/(?:blog|pages)\/([^/]+)\//);
    if (!match || !locales.includes(match[1])) return;
    const locale = match[1];
    // Raw HTML (also what remark plugins such as remark-collapse emit) is
    // parsed into elements first, as the browser would, then sanitized.
    tree = rehypeRaw()(tree, file) ?? tree;
    sanitize(tree);
    const hasPost = slug =>
      isPublished(slug) &&
      existsSync(join(root, "src/content/blog", locale, `${slug}.md`));
    const tags = localeTags[locale];
    const hasTag = tag => !tags || tags.has(tag);
    walk(tree, node => {
      if (node.type === "element" && node.tagName === "a") {
        const href = node.properties?.href;
        if (typeof href === "string") {
          node.properties.href = localizeHref(href, locale, hasPost, hasTag);
        }
      }
    });
    return tree;
  };
