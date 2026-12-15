// Integration tests over the built site. Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listSources } from "./lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = join(ROOT, "dist");

const read = path => readFileSync(join(DIST, path), "utf8");

const LOCALES = ["es", "pt"];

const routeList = name =>
  readFileSync(join(ROOT, "scripts/i18n/fixtures", name), "utf8")
    .split("\n")
    .map(line => line.trim())
    .filter(line => line && !line.startsWith("#"));

const baseline = routeList("en-routes.txt");
const retired = new Set(routeList("en-routes-retired.txt"));

/** Every HTML file under dist/<dir>, as paths relative to dist. */
const htmlFiles = dir =>
  readdirSync(join(DIST, dir), { withFileTypes: true, recursive: true })
    .filter(e => e.isFile() && e.name.endsWith(".html"))
    .map(e => join(e.parentPath ?? e.path, e.name).slice(DIST.length + 1).replace(/\\/g, "/"));

/** Whether an internal href resolves to a file of the built site. */
/** decodeURIComponent, or null for a malformed escape (a broken link). */
const safeDecode = text => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

const resolves = href => {
  const decoded = safeDecode(href.replace(/[?#].*$/, ""));
  if (decoded === null) return false;
  const path = decoded.replace(/^\//, "");
  if (path === "" || path.endsWith("/")) return existsSync(join(DIST, path, "index.html"));
  return (
    existsSync(join(DIST, path)) ||
    existsSync(join(DIST, path, "index.html")) ||
    existsSync(join(DIST, `${path}.html`))
  );
};

const englishPosts = () =>
  readdirSync(join(DIST, "posts"), { withFileTypes: true })
    .filter(e => e.isDirectory() && !/^\d+$/.test(e.name))
    .map(e => e.name)
    .filter(slug => existsSync(join(DIST, "posts", slug, "index.html")));

const isTranslated = (locale, slug) =>
  existsSync(join(DIST, locale, "posts", slug, "index.html"));

/** Pages of a paginated listing: index.html, 2/index.html, ... */
const listingPages = dir => {
  const pages = [read(`${dir}/index.html`)];
  for (let n = 2; existsSync(join(DIST, dir, String(n), "index.html")); n++) {
    pages.push(read(`${dir}/${n}/index.html`));
  }
  return pages.join("\n");
};

const alternateLink = locale =>
  new RegExp(`<link rel="alternate" hreflang="${locale}"`);

test("every baseline English route still exists", () => {
  const missing = baseline.filter(
    p => !retired.has(p) && !existsSync(join(DIST, p))
  );
  assert.deepEqual(
    missing,
    [],
    "English URLs disappeared. If a post was removed on purpose, add its routes to scripts/i18n/fixtures/en-routes-retired.txt"
  );
});

test("Suggest Changes links to the markdown source file", () => {
  const [slug] = englishPosts();
  assert.match(
    read(`posts/${slug}/index.html`),
    /href="https:\/\/github\.com\/obedmacallums\/obedmacallums\.com\/edit\/main\/src\/content\/blog\/[^"/]+\.md"/
  );
});

test("English routes are not polluted by locale folders", () => {
  for (const l of ["es", "pt"]) {
    assert.ok(!existsSync(join(DIST, "posts", l)), `/posts/${l}/ exists`);
    assert.ok(!existsSync(join(DIST, "tags", l)), `/tags/${l}/ exists`);
  }
});

test("English pages declare lang and hreflang", () => {
  const html = read("index.html");
  assert.match(html, /<html[^>]*lang="en"/);
  assert.match(
    html,
    /hreflang="x-default" href="https:\/\/obedmacallums\.com\/"/
  );
  assert.match(html, /hreflang="es" href="https:\/\/obedmacallums\.com\/es\/"/);
  assert.match(html, /hreflang="pt" href="https:\/\/obedmacallums\.com\/pt\/"/);
});

test("English posts announce exactly the translations that exist", () => {
  for (const slug of englishPosts()) {
    const html = read(`posts/${slug}/index.html`);
    const translated = LOCALES.filter(l => isTranslated(l, slug));
    for (const l of LOCALES) {
      assert.equal(
        alternateLink(l).test(html),
        translated.includes(l),
        `${slug}: hreflang="${l}"`
      );
    }
    if (translated.length === 0) {
      // A page with no translation declares no alternates at all, and the
      // switcher sends readers to the locale's home page.
      assert.doesNotMatch(html, /<link rel="alternate" hreflang=/, slug);
      assert.match(html, /href="\/es\/"[^>]*>\s*ES\s*</, slug);
    }
  }
});

test("English UI copy is unchanged", () => {
  const html = read("index.html");
  for (const s of [
    "Recent Posts",
    "All Posts",
    "Social Links:",
    "Skip to content",
  ]) {
    assert.ok(html.includes(s), s);
  }
});

for (const [l, tag] of [
  ["es", "es-419"],
  ["pt", "pt-BR"],
]) {
  test(`${l} home exists with lang ${tag}`, () => {
    const html = read(`${l}/index.html`);
    assert.match(html, new RegExp(`<html[^>]*lang="${tag}"`));
    assert.match(
      html,
      /hreflang="x-default" href="https:\/\/obedmacallums\.com\/"/
    );
  });

  test(`${l} pages only link localized internal routes`, () => {
    for (const p of [
      "index.html",
      "posts/index.html",
      "tags/index.html",
      "archives/index.html",
      "search/index.html",
      "about/index.html",
    ]) {
      const html = read(`${l}/${p}`);
      assert.doesNotMatch(
        html,
        // The language switcher's English link is the only allowed exception.
        /href="\/(posts|tags|archives|search|about)\/[^"]*"(?! hreflang="en")/,
        `${l}/${p}`
      );
    }
  });

  test(`${l} 404, rss and og exist`, () => {
    for (const p of ["404/index.html", "rss.xml", "og.png"]) {
      assert.ok(existsSync(join(DIST, l, p)), p);
    }
  });
}

test("root 404 redirects localized paths", () => {
  assert.match(read("404.html"), /location\.replace/);
});

test("about keeps its English URL", () => {
  assert.match(read("about/index.html"), /<h1[^>]*>About<\/h1>/);
});

test("sitemap links language alternates", () => {
  assert.match(
    read("sitemap-0.xml"),
    /<xhtml:link rel="alternate" hreflang="es" href="https:\/\/obedmacallums\.com\/es\/"/
  );
});

// Examples are picked from whatever is published, so retiring a post or a
// translation never breaks these tests.
const fullyTranslated = englishPosts().filter(s => LOCALES.every(l => isTranslated(l, s)));
const SEEDED = fullyTranslated[0];
const TOC_POST = fullyTranslated.find(s =>
  read(`posts/${s}/index.html`).includes("<summary>Open Table of Contents</summary>")
);

test("translated post is cross-linked with hreflang in both directions", t => {
  if (!SEEDED) return t.skip("no post is translated into every locale");
  const en = read(`posts/${SEEDED}/index.html`);
  const es = read(`es/posts/${SEEDED}/index.html`);
  assert.match(
    en,
    new RegExp(
      `<link rel="alternate" hreflang="es" href="https://obedmacallums\\.com/es/posts/${SEEDED}/"`
    )
  );
  assert.match(
    es,
    new RegExp(
      `<link rel="alternate" hreflang="en" href="https://obedmacallums\\.com/posts/${SEEDED}/"`
    )
  );
  assert.match(
    es,
    new RegExp(
      `<link rel="canonical" href="https://obedmacallums\\.com/es/posts/${SEEDED}/"`
    )
  );
});

test("es home shows no English UI copy", () => {
  const en = JSON.parse(readFileSync(join(ROOT, "src/i18n/ui/en.json"), "utf8"));
  const es = JSON.parse(readFileSync(join(ROOT, "src/i18n/ui/es.json"), "utf8"));
  const html = read("es/index.html");
  for (const key of Object.keys(en)) {
    if (key.startsWith("_") || en[key] === es[key] || en[key].includes("{")) {
      continue;
    }
    assert.ok(!html.includes(`>${en[key]}<`), key);
  }
});

test("translated post TOC is collapsed", t => {
  if (!TOC_POST) return t.skip("no translated post has a table of contents");
  assert.match(
    read(`es/posts/${TOC_POST}/index.html`),
    /<details>[\s\S]*Tabla de contenidos/i
  );
});

test("locale listings show exactly the translated posts", () => {
  for (const l of LOCALES) {
    const html = listingPages(`${l}/posts`);
    for (const slug of englishPosts()) {
      assert.equal(
        html.includes(`/${l}/posts/${slug}/`),
        isTranslated(l, slug),
        `${l}: ${slug}`
      );
    }
  }
});

const internalLinks = html =>
  [...html.matchAll(/<a [^>]*href="(\/[^/"][^"]*|\/)"/g)].map(m => m[1]);

// Links without a locale prefix lead to English pages; the English test below
// owns them, so a broken link in an English source is reported once, there.
test("translated pages only link to pages that exist", () => {
  for (const l of LOCALES) {
    for (const file of htmlFiles(l)) {
      for (const href of internalLinks(read(file))) {
        if (href !== `/${l}` && !href.startsWith(`/${l}/`)) continue;
        assert.ok(resolves(href), `${file} links to missing ${href}`);
      }
    }
  }
});

test("English pages only link to pages that exist", () => {
  const english = readdirSync(DIST, { withFileTypes: true })
    .filter(e => !LOCALES.includes(e.name))
    .flatMap(e =>
      e.isDirectory() ? htmlFiles(e.name) : e.name.endsWith(".html") ? [e.name] : []
    );
  for (const file of english) {
    for (const href of internalLinks(read(file))) {
      if (LOCALES.some(l => href === `/${l}/` || href.startsWith(`/${l}/`))) continue;
      assert.ok(resolves(href), `${file} links to missing ${href}`);
    }
  }
});

test("structured data is valid JSON and cannot close its script tag", () => {
  for (const file of [...htmlFiles("posts"), ...LOCALES.flatMap(l => htmlFiles(l))]) {
    for (const [, json] of read(file).matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g
    )) {
      assert.ok(!json.includes("<"), `${file}: raw "<" in JSON-LD`);
      assert.doesNotThrow(() => JSON.parse(json), file);
    }
  }
});

test("translations are published only for published English posts", () => {
  for (const l of LOCALES) {
    for (const e of readdirSync(join(DIST, l, "posts"), { withFileTypes: true })) {
      if (!e.isDirectory() || /^\d+$/.test(e.name)) continue;
      if (!existsSync(join(DIST, l, "posts", e.name, "index.html"))) continue;
      assert.ok(
        existsSync(join(DIST, "posts", e.name, "index.html")),
        `/${l}/posts/${e.name}/ has no published English post`
      );
    }
  }
});

test("about pages announce only translated about pages", () => {
  const indexable = l =>
    !/name="robots" content="noindex"/.test(read(`${l}/about/index.html`));
  for (const page of ["about/index.html", ...LOCALES.map(l => `${l}/about/index.html`)]) {
    const html = read(page);
    for (const l of LOCALES) {
      assert.equal(alternateLink(l).test(html), indexable(l), `${page}: ${l}`);
    }
  }
});

test("the sitemap lists no noindex page", () => {
  const sitemap = read("sitemap-0.xml");
  for (const [, url] of sitemap.matchAll(/<loc>https:\/\/obedmacallums\.com\/([^<]*)<\/loc>/g)) {
    const file = url === "" || url.endsWith("/") ? `${url}index.html` : url;
    if (!existsSync(join(DIST, file))) continue;
    assert.doesNotMatch(read(file), /name="robots" content="noindex"/, url);
  }
});

test("locale feeds link their channel to the locale home page", () => {
  for (const l of LOCALES) {
    assert.match(
      read(`${l}/rss.xml`),
      new RegExp(`<channel><title>[^<]*</title><description>[^<]*</description><link>https://obedmacallums\\.com/${l}/</link>`)
    );
  }
});

test("translated about pages are indexable", () => {
  for (const l of LOCALES) {
    const translated = existsSync(join(ROOT, `src/content/pages/${l}/about.md`));
    assert.equal(/name="robots"/.test(read(`${l}/about/index.html`)), !translated, l);
  }
});

test("collapsed TOC summary is localized", t => {
  if (!TOC_POST) return t.skip("no translated post has a table of contents");
  const es = read(`es/posts/${TOC_POST}/index.html`);
  assert.doesNotMatch(es, /Open Tabla de contenidos/);
  assert.match(es, /<summary>Abrir tabla de contenidos<\/summary>/);
  assert.match(
    read(`pt/posts/${TOC_POST}/index.html`),
    /<summary>Abrir índice<\/summary>/
  );
  assert.match(
    read(`posts/${TOC_POST}/index.html`),
    /<summary>Open Table of Contents<\/summary>/
  );
});

test("drafts and scheduled posts have no page", () => {
  const soon = Date.now() + 24 * 60 * 60 * 1000;
  for (const source of listSources(ROOT)) {
    if (source.kind !== "post" || !(source.draft || source.date > soon)) continue;
    for (const dir of ["", ...LOCALES.map(l => `${l}/`)]) {
      assert.ok(
        !existsSync(join(DIST, `${dir}posts`, source.id, "index.html")),
        `/${dir}posts/${source.id}/ is published`
      );
    }
  }
});

// ---------- listings, pagination labels, link coverage (Codex review 4) ----------

/** dist paths of listing pages: posts/, posts/N/, tags/<t>/, tags/<t>/N/. */
const listingPaths = prefix => {
  const out = [];
  const add = dir => {
    if (existsSync(join(DIST, prefix, dir, "index.html"))) out.push(`${dir}/`);
    for (const e of existsSync(join(DIST, prefix, dir))
      ? readdirSync(join(DIST, prefix, dir), { withFileTypes: true })
      : []) {
      if (e.isDirectory() && /^\d+$/.test(e.name)) out.push(`${dir}/${e.name}/`);
    }
  };
  add("posts");
  for (const e of existsSync(join(DIST, prefix, "tags"))
    ? readdirSync(join(DIST, prefix, "tags"), { withFileTypes: true })
    : []) {
    if (e.isDirectory()) add(`tags/${e.name}`);
  }
  return out;
};

test("listing pages announce the same page in every locale that has it", () => {
  const all = ["en", ...LOCALES];
  const prefixOf = l => (l === "en" ? "" : `${l}/`);
  for (const l of all) {
    for (const path of listingPaths(prefixOf(l))) {
      const html = read(`${prefixOf(l)}${path}index.html`);
      for (const other of all) {
        const exists = existsSync(join(DIST, prefixOf(other), path, "index.html"));
        const href = `/${prefixOf(other)}${path}`;
        assert.equal(
          new RegExp(`<a [^>]*href="${href}"[^>]*hreflang="${other === "en" ? "en" : other}"`).test(html) ||
            new RegExp(`<a [^>]*hreflang="${other}"[^>]*href="${href}"`).test(html),
          exists,
          `${prefixOf(l)}${path}: switcher link to ${href}`
        );
      }
    }
  }
});

test("pagination buttons have descriptive accessible labels", () => {
  const html = read("posts/index.html");
  assert.match(html, /aria-label="Next page"/);
  assert.doesNotMatch(html, /aria-label="Next"/);
});

/** Every link target of a page, resolved to a site path (with fragment). */
const siteLinks = (file, html) => {
  const page = `https://obedmacallums.com/${file.replace(/index\.html$/, "")}`;
  const links = [];
  for (const [, raw] of html.matchAll(/<a [^>]*href="([^"]*)"/g)) {
    const href = raw.replace(/&amp;/g, "&");
    if (/^(mailto:|tel:|javascript:)/i.test(href) || href === "") continue;
    const url = new URL(href, page);
    if (url.origin !== "https://obedmacallums.com") continue;
    links.push({ href, path: url.pathname, hash: url.hash.slice(1) });
  }
  return links;
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeEntities = text =>
  text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return String.fromCodePoint(code);
    }
    return ENTITIES[name.toLowerCase()] ?? entity;
  });

/** Whether the page has an element whose id (or name) is `anchor`. */
const hasAnchor = (html, anchor) =>
  [...html.matchAll(/\s(?:id|name)="([^"]*)"/g)].some(m => decodeEntities(m[1]) === anchor);

/** The HTML file a site path is served from (relative to dist), or null. */
const servedFile = path => {
  const decoded = safeDecode(path);
  if (decoded === null) return null;
  const rel = decoded.replace(/^\//, "");
  const candidates =
    rel === "" || rel.endsWith("/")
      ? [`${rel}index.html`]
      : [rel, `${rel}/index.html`, `${rel}.html`];
  return (
    candidates.find(c => existsSync(join(DIST, c)) && statSync(join(DIST, c)).isFile()) ??
    null
  );
};

const allHtml = () =>
  readdirSync(DIST, { withFileTypes: true, recursive: true })
    .filter(e => e.isFile() && e.name.endsWith(".html"))
    .map(e => join(e.parentPath ?? e.path, e.name).slice(DIST.length + 1).replace(/\\/g, "/"));

const isLocalePath = path => LOCALES.some(l => path === `/${l}` || path.startsWith(`/${l}/`));

/**
 * Same-site links (relative, absolute or #fragment) of `files` whose target
 * `wanted(path)` accepts, that lead to a missing page or a missing anchor.
 */
const brokenSiteLinks = (files, wanted) => {
  const problems = [];
  for (const file of files) {
    for (const { href, path, hash } of siteLinks(file, read(file))) {
      if (!wanted(path)) continue;
      const target = servedFile(path);
      if (!target) {
        problems.push(`${file}: ${href} (missing page)`);
        continue;
      }
      if (!hash || !target.endsWith(".html")) continue;
      const anchor = safeDecode(hash);
      if (anchor === null) {
        problems.push(`${file}: ${href} (malformed #${hash})`);
        continue;
      }
      if (!hasAnchor(read(target), anchor)) problems.push(`${file}: ${href} (missing #${anchor})`);
    }
  }
  return problems;
};

const translatedHtml = () => allHtml().filter(f => LOCALES.some(l => f.startsWith(`${l}/`)));
const englishHtml = () => allHtml().filter(f => !LOCALES.some(l => f.startsWith(`${l}/`)));

// Links into a locale come from translations, the language switcher or
// hreflang: translation problems, checked in the translation workflow too.
test("translated pages only link to anchors that exist, including relative and #fragment links", () => {
  assert.deepEqual(brokenSiteLinks(translatedHtml(), isLocalePath), []);
});

test("links from English pages into translations resolve", () => {
  assert.deepEqual(brokenSiteLinks(englishHtml(), isLocalePath), []);
});

// Links to English pages carry the English source's own URL and anchor:
// English problems, which the translation workflow skips ("^English pages
// only link") so they never hold back translations; CI still checks them.
test("English pages only link to anchors that exist, including relative and #fragment links", () => {
  assert.deepEqual(brokenSiteLinks(englishHtml(), path => !isLocalePath(path)), []);
});

test("English pages only link to anchors that exist, as linked from translated pages", () => {
  assert.deepEqual(brokenSiteLinks(translatedHtml(), path => !isLocalePath(path)), []);
});
