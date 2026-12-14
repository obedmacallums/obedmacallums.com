// Internal links inside translated posts and pages. The English source is the
// reference: a link to another post points to its translation only when that
// translation exists, otherwise to the English post (never to a 404).
// Plain JS so astro.config.ts and the node:test suite can both import it.
import { existsSync } from "node:fs";
import { join } from "node:path";

const LOCALIZED_ROUTES = /^\/(posts|tags|archives|search|about)(\/|$)/;

/**
 * The href a page in `locale` should use for `href`. `hasPost(slug)` tells
 * whether the post `slug` is translated into `locale`.
 */
export const localizeHref = (href, locale, hasPost) => {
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
  const post = path.match(/^\/posts\/([^/]+)\/?$/);
  if (post && !/^\d+$/.test(post[1]) && !hasPost(decodeURIComponent(post[1]))) {
    return `${path}${rest}`;
  }
  return `${prefix}${path}${rest}`;
};

const walk = (node, visit) => {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
};

/**
 * Rehype plugin: localizes the links of Markdown files under
 * src/content/{blog,pages}/<locale>/. English files are left untouched.
 */
export const rehypeLocalizeLinks =
  ({ root, locales }) =>
  () =>
  (tree, file) => {
    const path = String(file?.path ?? file?.history?.[0] ?? "").replace(
      /\\/g,
      "/"
    );
    const match = path.match(/\/src\/content\/(?:blog|pages)\/([^/]+)\//);
    if (!match || !locales.includes(match[1])) return;
    const locale = match[1];
    const hasPost = slug =>
      existsSync(join(root, "src/content/blog", locale, `${slug}.md`));
    walk(tree, node => {
      if (node.type === "element" && node.tagName === "a") {
        const href = node.properties?.href;
        if (typeof href === "string") {
          node.properties.href = localizeHref(href, locale, hasPost);
        }
      }
    });
  };
