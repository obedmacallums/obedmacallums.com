// Integration tests over the built site. Run after `npm run build`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST = join(ROOT, "dist");

const read = path => readFileSync(join(DIST, path), "utf8");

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

test("untranslated English post does not announce translations", () => {
  const html = read("posts/docker-basics/index.html");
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
