// Integration tests over the built site. Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = join(ROOT, "dist");

const read = path => readFileSync(join(DIST, path), "utf8");

// An English post without a translation in `locale`, or undefined once every
// post is translated (the workflow runs these tests after each backfill batch).
const untranslatedPost = locale =>
  readdirSync(join(DIST, "posts"), { withFileTypes: true })
    .filter(e => e.isDirectory() && !/^\d+$/.test(e.name))
    .map(e => e.name)
    .find(
      slug =>
        existsSync(join(DIST, "posts", slug, "index.html")) &&
        !existsSync(join(DIST, locale, "posts", slug, "index.html"))
    );

const baseline = readFileSync(
  join(ROOT, "scripts/i18n/fixtures/en-routes.txt"),
  "utf8"
)
  .split("\n")
  .map(line => line.trim())
  .filter(Boolean);

test("every baseline English route still exists", () => {
  const missing = baseline.filter(p => !existsSync(join(DIST, p)));
  assert.deepEqual(missing, []);
});

test("Suggest Changes links to the markdown source file", () => {
  assert.match(
    read("posts/docker-basics/index.html"),
    /href="https:\/\/github\.com\/obedmacallums\/obedmacallums\.com\/edit\/main\/src\/content\/blog\/docker-basics\.md"/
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

test("untranslated English post does not announce translations", t => {
  const slug = untranslatedPost("es");
  if (!slug) return t.skip("every post is translated");
  const html = read(`posts/${slug}/index.html`);
  // A page with no translation declares no alternates at all.
  assert.doesNotMatch(html, /<link rel="alternate" hreflang=/);
  assert.match(html, /href="\/es\/"[^>]*>\s*ES\s*</);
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

const SEEDED = "fastapi-kubernetes-github-actions";

test("translated post is cross-linked with hreflang in both directions", () => {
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

test("translated post TOC is collapsed", () => {
  assert.match(
    read(`es/posts/${SEEDED}/index.html`),
    /<details>[\s\S]*Tabla de contenidos/i
  );
});

test("only translated posts appear in es listings", () => {
  const html = read("es/posts/index.html");
  assert.ok(html.includes(`/es/posts/${SEEDED}/`));
  const slug = untranslatedPost("es");
  if (slug) assert.ok(!html.includes(`/es/posts/${slug}/`), slug);
});

test("translated about page is indexable", () => {
  assert.doesNotMatch(read("es/about/index.html"), /name="robots"/);
});

test("collapsed TOC summary is localized", () => {
  const es = read(`es/posts/${SEEDED}/index.html`);
  assert.doesNotMatch(es, /Open Tabla de contenidos/);
  assert.match(es, /<summary>Abrir tabla de contenidos<\/summary>/);
  assert.match(
    read(`pt/posts/${SEEDED}/index.html`),
    /<summary>Abrir índice<\/summary>/
  );
  assert.match(
    read(`posts/${SEEDED}/index.html`),
    /<summary>Open Table of Contents<\/summary>/
  );
});
