import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { englishPostId, findWork, sha256, targetPath } from "./lib.mjs";

let root;

const write = (path, content) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};

const post = ({ title, date, draft = false, slug }) =>
  [
    "---",
    "author: Obed Macallums",
    `pubDatetime: ${date}`,
    `title: "${title}"`,
    ...(slug ? [`slug: ${slug}`] : []),
    "featured: false",
    `draft: ${draft}`,
    "tags:",
    "  - docker",
    `description: "About ${title}"`,
    "---",
    "",
    `Body of ${title}.`,
    "",
  ].join("\n");

const translation = (sourceRel, extra = {}) => {
  const meta = Object.entries(extra).map(([k, v]) => `${k}: ${v}`);
  return ["---", 'title: "Traducido"', ...meta, "---", "", "Cuerpo.", ""].join(
    "\n"
  );
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "i18n-"));
  write("src/i18n/ui/en.json", '{\n  "nav.home": "Home"\n}\n');
  write("src/content/pages/about.md", '---\ntitle: "About"\n---\n\nHi.\n');
  write(
    "src/content/blog/newer.md",
    post({ title: "Newer", date: "2026-02-01T00:00:00Z" })
  );
  write(
    "src/content/blog/older.md",
    post({ title: "Older", date: "2025-01-01T00:00:00Z" })
  );
  write(
    "src/content/blog/drafted.md",
    post({ title: "Drafted", date: "2026-03-01T00:00:00Z", draft: true })
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const ids = work => work.pending.map(w => `${w.locale}:${w.kind}:${w.id}`);

test("englishPostId prefers frontmatter slug", () => {
  assert.equal(englishPostId("My File.md", { slug: "custom-slug" }), "custom-slug");
  assert.equal(englishPostId("My File.md", {}), "my-file");
  assert.equal(englishPostId("docker-basics.md", {}), "docker-basics");
});

test("sha256 ignores line endings", () => {
  assert.equal(sha256("a\r\nb\r\n"), sha256("a\nb\n"));
  assert.match(sha256("x"), /^[0-9a-f]{64}$/);
});

test("everything is pending when no translations exist", () => {
  const work = findWork({ root, locales: ["es"], maxPosts: 10 });
  assert.deepEqual(ids(work), [
    "es:ui:ui",
    "es:page:about",
    "es:post:newer",
    "es:post:older",
  ]);
  assert.deepEqual(work.orphans, []);
});

test("drafts are never pending", () => {
  const work = findWork({ root, locales: ["es", "pt"], maxPosts: 10 });
  assert.ok(!work.pending.some(w => w.id === "drafted"));
});

test("up-to-date translation is not pending; editing the source makes it pending", () => {
  const source = post({ title: "Newer", date: "2026-02-01T00:00:00Z" });
  write(
    "src/content/blog/es/newer.md",
    translation("newer.md", {
      translationOf: "newer",
      sourceHash: sha256(source),
    })
  );
  assert.ok(!ids(findWork({ root, locales: ["es"], maxPosts: 10 })).includes("es:post:newer"));

  write("src/content/blog/newer.md", source + "\nMore text.\n");
  assert.ok(ids(findWork({ root, locales: ["es"], maxPosts: 10 })).includes("es:post:newer"));
});

test("ui dictionary is pending until its _sourceHash matches en.json", () => {
  const en = '{\n  "nav.home": "Home"\n}\n';
  write("src/i18n/ui/es.json", JSON.stringify({ "nav.home": "Inicio", _sourceHash: sha256(en) }));
  assert.ok(!ids(findWork({ root, locales: ["es"], maxPosts: 10 })).includes("es:ui:ui"));
  write("src/i18n/ui/en.json", '{\n  "nav.home": "Home",\n  "nav.posts": "Posts"\n}\n');
  assert.ok(ids(findWork({ root, locales: ["es"], maxPosts: 10 })).includes("es:ui:ui"));
});

test("maxPosts caps posts per locale but never ui/pages", () => {
  const { pending } = findWork({ root, locales: ["es", "pt"], maxPosts: 1 });
  assert.equal(pending.filter(w => w.kind === "post").length, 2);
  assert.equal(pending.filter(w => w.kind !== "post").length, 4);
  // The newest post goes first.
  assert.ok(pending.filter(w => w.kind === "post").every(w => w.id === "newer"));
});

test("translations of deleted or drafted posts are orphans", () => {
  write("src/content/blog/es/gone.md", translation("gone.md"));
  write("src/content/blog/es/drafted.md", translation("drafted.md"));
  write("src/content/blog/es/older.md", translation("older.md"));
  const { orphans } = findWork({ root, locales: ["es"], maxPosts: 10 });
  assert.deepEqual(orphans.sort(), [
    "src/content/blog/es/drafted.md",
    "src/content/blog/es/gone.md",
  ]);
});

test("target path uses the slug, not the filename", () => {
  write(
    "src/content/blog/file-name.md",
    post({ title: "Slugged", date: "2026-04-01T00:00:00Z", slug: "real-slug" })
  );
  const item = findWork({ root, locales: ["es"], maxPosts: 10 }).pending.find(
    w => w.source === "src/content/blog/file-name.md"
  );
  assert.equal(item.id, "real-slug");
  assert.equal(item.target, "src/content/blog/es/real-slug.md");
  assert.equal(targetPath("post", "real-slug", "pt"), "src/content/blog/pt/real-slug.md");
  assert.equal(targetPath("ui", "ui", "pt"), "src/i18n/ui/pt.json");
  assert.equal(targetPath("page", "about", "es"), "src/content/pages/es/about.md");
});
