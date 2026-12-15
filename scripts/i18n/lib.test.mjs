import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import matter from "gray-matter";
import { localizeHref, rehypeLocalizeLinks } from "../../src/i18n/links.mjs";
import { headingIds, validateBody } from "./markdown.mjs";
import {
  applyTranslations,
  englishPostId,
  findWork,
  sha256,
  stampJson,
  stampMarkdown,
  targetPath,
  validateTranslation,
} from "./lib.mjs";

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

// ---------- validation and stamping ----------

const FENCE = "```";
const sourceMd = [
  "---",
  "author: Obed Macallums",
  "pubDatetime: 2026-02-01T00:00:00Z",
  'title: "Docker Basics"',
  "slug: docker-basics",
  "featured: false",
  "draft: false",
  "tags:",
  "  - docker",
  'description: "Learn Docker"',
  "---",
  "",
  "Intro.",
  "",
  "## Table of Contents",
  "",
  `${FENCE}bash`,
  "# build the image",
  "docker build .",
  FENCE,
  "",
].join("\n");

const goodEs = sourceMd
  .replace('title: "Docker Basics"', 'title: "Docker: conceptos básicos"')
  .replace("slug: docker-basics\n", "")
  .replace('description: "Learn Docker"', 'description: "Aprende Docker"')
  .replace("Intro.", "Introducción.")
  .replace("## Table of Contents", "## Tabla de contenidos")
  .replace("# build the image", "# construir la imagen");

const mdItem = {
  locale: "es",
  kind: "post",
  id: "docker-basics",
  source: "src/content/blog/docker-basics.md",
  target: "src/content/blog/es/docker-basics.md",
  hash: sha256(sourceMd),
};
const opts = { tocHeading: "Tabla de contenidos" };
const meta = {
  translationOf: "docker-basics",
  sourceHash: sha256(sourceMd),
  translatedAt: "2026-12-14T00:00:00.000Z",
};

test("valid markdown translation passes", () => {
  assert.deepEqual(validateTranslation(mdItem, goodEs, sourceMd, opts), []);
});

test("broken YAML from an unquoted colon is rejected", () => {
  const bad = goodEs.replace(
    'title: "Docker: conceptos básicos"',
    "title: Docker: conceptos: básicos"
  );
  assert.ok(validateTranslation(mdItem, bad, sourceMd, opts).length > 0);
});

test("missing description is rejected", () => {
  const bad = goodEs.replace('description: "Aprende Docker"\n', "");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /description/);
});

test("changed tags are rejected", () => {
  const bad = goodEs.replace("  - docker", "  - contenedores");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /tags/);
});

test("a dropped code block is rejected", () => {
  const bad = goodEs.replace(/```bash[\s\S]*?```\n/, "");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /code/);
});

test("untranslated table of contents heading is rejected", () => {
  const bad = goodEs.replace("## Tabla de contenidos", "## Table of Contents");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /Tabla de contenidos/);
});

test("slug in translation frontmatter is rejected", () => {
  const bad = goodEs.replace("featured: false", "slug: docker-basics\nfeatured: false");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /slug/);
});

const enJson = JSON.stringify(
  { "search.resultsOne": "Found {count} result for '{query}'", "nav.home": "Home" },
  null,
  2
);
const uiItem = { ...mdItem, kind: "ui", id: "ui", target: "src/i18n/ui/es.json" };

test("valid ui json passes", () => {
  const es = JSON.stringify({
    "search.resultsOne": "Se encontró {count} resultado para '{query}'",
    "nav.home": "Inicio",
  });
  assert.deepEqual(validateTranslation(uiItem, es, enJson, opts), []);
});

test("ui json with missing key or changed placeholder is rejected", () => {
  const changed = JSON.stringify({
    "search.resultsOne": "Se encontró {count} resultado",
    "nav.home": "Inicio",
  });
  assert.match(validateTranslation(uiItem, changed, enJson, opts).join(), /search\.resultsOne/);
  const missing = JSON.stringify({ "nav.home": "Inicio" });
  assert.match(validateTranslation(uiItem, missing, enJson, opts).join(), /search\.resultsOne/);
});

test("stampMarkdown appends meta at the end and is idempotent", () => {
  const once = stampMarkdown(goodEs, meta);
  assert.equal(stampMarkdown(once, meta), once);
  assert.match(
    once,
    /description: "Aprende Docker"\ntranslationOf: "docker-basics"\nsourceHash: "[0-9a-f]{64}"\ntranslatedAt: "[^"]+"\n---\n/
  );
  assert.equal(matter(once).data.sourceHash, meta.sourceHash);
});

test("stampJson adds _sourceHash and _translatedAt", () => {
  const out = JSON.parse(stampJson('{"nav.home": "Inicio"}', meta));
  assert.equal(out._sourceHash, meta.sourceHash);
  assert.equal(out._translatedAt, meta.translatedAt);
  assert.equal(out["nav.home"], "Inicio");
});

test("stamped translation is no longer pending", () => {
  const source = post({ title: "Newer", date: "2026-02-01T00:00:00Z" });
  write(
    "src/content/blog/es/newer.md",
    stampMarkdown(translation("newer.md"), {
      translationOf: "newer",
      sourceHash: sha256(source),
      translatedAt: meta.translatedAt,
    })
  );
  assert.ok(!ids(findWork({ root, locales: ["es"], maxPosts: 10 })).includes("es:post:newer"));
});

// ---------- render-prompt ----------

const RENDER = fileURLToPath(new URL("./render-prompt.mjs", import.meta.url));

test("render-prompt fills placeholders for one locale only", () => {
  const work = findWork({ root, locales: ["es", "pt"], maxPosts: 10 });
  const workFile = join(root, "work.json");
  writeFileSync(workFile, JSON.stringify(work));
  const out = execFileSync("node", [RENDER, workFile, "es"]).toString();
  assert.match(out, /neutral Latin American Spanish/);
  assert.match(out, /## Tabla de contenidos/);
  assert.ok(out.includes("→ .i18n-out/src/content/blog/es/newer.md"));
  assert.doesNotMatch(out, /prefixing/); // internal links stay as in the source
  assert.ok(!out.includes("/pt/"));
  assert.doesNotMatch(out, /\{\{/);
});

test("render-prompt prints nothing for a locale without work", () => {
  const workFile = join(root, "work.json");
  writeFileSync(workFile, JSON.stringify({ pending: [], orphans: [] }));
  assert.equal(execFileSync("node", [RENDER, workFile, "es"]).toString(), "");
});

test("page without description in its source passes without one", () => {
  const source = '---\ntitle: "About"\n---\n\n## Me\n\nHi.\n';
  const es = '---\ntitle: "Acerca de"\n---\n\n## Yo\n\nHola.\n';
  const pageItem = { ...mdItem, kind: "page", id: "about" };
  assert.deepEqual(validateTranslation(pageItem, es, source, opts), []);
  const noTitle = '---\nfoo: "x"\n---\n\nHola.\n';
  assert.match(validateTranslation(pageItem, noTitle, source, opts).join(), /title/);
});

// ---------- hardening (review findings) ----------

const withBody = (md, extra) => md.replace("Introducción.", `Introducción.\n\n${extra}`);
const srcWith = extra => sourceMd.replace("Intro.", `Intro.\n\n${extra}`);

test("raw HTML that is not in the source is rejected", () => {
  const bad = withBody(goodEs, '<script>alert("x")</script>');
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /HTML/);
  const handler = withBody(goodEs, '<img src="/a.png" onerror="alert(1)">');
  assert.match(validateTranslation(mdItem, handler, sourceMd, opts).join(), /HTML/);
});

test("HTML from the source may keep its tags with translated text", () => {
  const src = srcWith('<figure><img src="/a.png" alt="A cat"></figure>');
  const es = withBody(goodEs, '<figure><img src="/a.png" alt="Un gato"></figure>');
  assert.deepEqual(validateTranslation(mdItem, es, src, opts), []);
});

test("links that are not in the source are rejected", () => {
  for (const link of [
    "[gana](https://evil.example/)",
    "[x](javascript:alert(1))",
    "![x](https://evil.example/p.png)",
    "<https://evil.example/>",
  ]) {
    const bad = withBody(goodEs, link);
    assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /link/, link);
  }
});

test("source links may stay as they are or gain the locale prefix", () => {
  const src = srcWith("[FastAPI](/posts/intro/) and [docs](https://fastapi.tiangolo.com/)");
  const same = withBody(goodEs, "[FastAPI](/posts/intro/) y [docs](https://fastapi.tiangolo.com/)");
  const prefixed = withBody(goodEs, "[FastAPI](/es/posts/intro/) y [docs](https://fastapi.tiangolo.com/)");
  assert.deepEqual(validateTranslation(mdItem, same, src, opts), []);
  assert.deepEqual(validateTranslation(mdItem, prefixed, src, opts), []);
});

test("links inside code are not checked", () => {
  const es = goodEs.replace("docker build .", "curl https://example.com/install.sh");
  const src = sourceMd.replace("docker build .", "curl https://example.com/install.sh");
  assert.deepEqual(validateTranslation(mdItem, es, src, opts), []);
});

test("frontmatter fields that are not in the source are rejected", () => {
  for (const extra of [
    'canonicalURL: "https://evil.example/"',
    "editPost:\n  url: https://evil.example/",
    'ogImage: "https://evil.example/og.png"',
  ]) {
    const bad = goodEs.replace("featured: false", `${extra}\nfeatured: false`);
    assert.ok(validateTranslation(mdItem, bad, sourceMd, opts).length > 0, extra);
  }
});

test("every field other than title and description is copied unchanged", () => {
  const bad = goodEs.replace("author: Obed Macallums", "author: Someone Else");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /author/);
});

test("stamp fields written by the translator are rejected", () => {
  const bad = goodEs.replace("featured: false", 'translationOf: "other-post"\nfeatured: false');
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /translationOf/);
});

test("ui json that is not a plain object is rejected without throwing", () => {
  for (const content of ["null", "[]", '"Inicio"', "3"]) {
    assert.ok(validateTranslation(uiItem, content, enJson, opts).length > 0, content);
  }
});

test("ui json values with HTML are rejected", () => {
  const es = JSON.stringify({
    "search.resultsOne": "Se encontró {count} resultado para '{query}'",
    "nav.home": '<img src=x onerror="alert(1)">',
  });
  assert.match(validateTranslation(uiItem, es, enJson, opts).join(), /nav\.home/);
});

test("stampMarkdown replaces quoted stamp keys instead of duplicating them", () => {
  const quoted = goodEs.replace("featured: false", '"sourceHash": "old"\nfeatured: false');
  const out = stampMarkdown(quoted, meta);
  assert.equal((out.match(/sourceHash/g) ?? []).length, 1);
  assert.equal(matter(out).data.sourceHash, meta.sourceHash);
});

test("orphans are found in nested folders and nested ids are kept", () => {
  write(
    "src/content/blog/guide.md",
    post({ title: "Guide", date: "2026-04-01T00:00:00Z", slug: "guides/intro" })
  );
  write("src/content/blog/es/guides/intro.md", translation("guide.md"));
  write("src/content/blog/es/guides/old.md", translation("old.md"));
  const { orphans } = findWork({ root, locales: ["es"], maxPosts: 10 });
  assert.deepEqual(orphans, ["src/content/blog/es/guides/old.md"]);
});

// applyTranslations: staged outputs → validated, stamped repo files.
const stagedRoot = () => join(root, ".staged");
const stage = (path, content) => {
  mkdirSync(dirname(join(stagedRoot(), path)), { recursive: true });
  writeFileSync(join(stagedRoot(), path), content);
};
const newerSource = () => post({ title: "Newer", date: "2026-02-01T00:00:00Z" });
const newerItem = () => ({
  locale: "es",
  kind: "post",
  id: "newer",
  source: "src/content/blog/newer.md",
  target: "src/content/blog/es/newer.md",
  hash: sha256(newerSource()),
});
const goodNewerEs = () =>
  newerSource()
    .replace('title: "Newer"', 'title: "Más nuevo"')
    .replace('description: "About Newer"', 'description: "Sobre lo nuevo"')
    .replace("Body of Newer.", "Cuerpo.");
const apply = pending =>
  applyTranslations({
    root,
    pending,
    stagedDir: stagedRoot(),
    locales: { es: { tocHeading: "Tabla de contenidos" } },
    translatedAt: meta.translatedAt,
  });
const OLD = "---\ntitle: \"Viejo\"\nsourceHash: \"old\"\n---\n\nViejo.\n";

test("valid staged translation is stamped into its target", () => {
  stage("src/content/blog/es/newer.md", goodNewerEs());
  const result = apply([newerItem()]);
  assert.deepEqual(result.stamped, ["src/content/blog/es/newer.md"]);
  const out = readFileSync(join(root, "src/content/blog/es/newer.md"), "utf8");
  assert.equal(matter(out).data.sourceHash, newerItem().hash);
  assert.equal(matter(out).data.translationOf, "newer");
});

test("missing staged translation leaves the published one untouched", () => {
  write("src/content/blog/es/newer.md", OLD);
  const result = apply([newerItem()]);
  assert.equal(result.missing.length, 1);
  assert.equal(readFileSync(join(root, "src/content/blog/es/newer.md"), "utf8"), OLD);
});

test("rejected staged translation leaves the published one untouched", () => {
  write("src/content/blog/es/newer.md", OLD);
  stage("src/content/blog/es/newer.md", withBody(goodNewerEs(), "<script>x</script>"));
  stage(
    "src/content/blog/es/newer.md",
    goodNewerEs().replace("Cuerpo.", "Cuerpo.\n\n<script>x</script>")
  );
  const result = apply([newerItem()]);
  assert.equal(result.rejected.length, 1);
  assert.equal(readFileSync(join(root, "src/content/blog/es/newer.md"), "utf8"), OLD);
});

test("translation of a source that changed after detection is skipped", () => {
  stage("src/content/blog/es/newer.md", goodNewerEs());
  write("src/content/blog/newer.md", newerSource().replace("Body of Newer.", "Edited."));
  const result = apply([newerItem()]);
  assert.equal(result.skipped.length, 1);
  assert.ok(!existsSync(join(root, "src/content/blog/es/newer.md")));
});

test("translation of a deleted source is skipped", () => {
  stage("src/content/blog/es/newer.md", goodNewerEs());
  rmSync(join(root, "src/content/blog/newer.md"));
  assert.equal(apply([newerItem()]).skipped.length, 1);
});

test("one failing item does not stop the others", () => {
  mkdirSync(join(stagedRoot(), "src/i18n/ui/es.json"), { recursive: true }); // EISDIR
  stage("src/content/blog/es/newer.md", goodNewerEs());
  const uiSource = readFileSync(join(root, "src/i18n/ui/en.json"), "utf8");
  const ui = {
    locale: "es",
    kind: "ui",
    id: "ui",
    source: "src/i18n/ui/en.json",
    target: "src/i18n/ui/es.json",
    hash: sha256(uiSource),
  };
  const result = apply([ui, newerItem()]);
  assert.equal(result.rejected.length, 1);
  assert.deepEqual(result.stamped, ["src/content/blog/es/newer.md"]);
});

test("only targets listed in the work file are read from the staging folder", () => {
  stage("src/content/blog/es/newer.md", goodNewerEs());
  stage("src/components/Evil.astro", "<script>x</script>");
  apply([newerItem()]);
  assert.ok(!existsSync(join(root, "src/components/Evil.astro")));
});

// ---------- link localization ----------

test("localizeHref points internal links to the locale when the page exists", () => {
  const has = slug => slug === "translated";
  assert.equal(localizeHref("/posts/translated/", "es", has), "/es/posts/translated/");
  assert.equal(localizeHref("/posts/translated/#setup", "es", has), "/es/posts/translated/#setup");
  assert.equal(localizeHref("/posts/missing/", "es", has), "/posts/missing/");
  assert.equal(localizeHref("/es/posts/missing/", "es", has), "/posts/missing/");
  assert.equal(localizeHref("/es/posts/translated/", "es", has), "/es/posts/translated/");
  assert.equal(localizeHref("/tags/docker/", "pt", has), "/pt/tags/docker/");
  assert.equal(localizeHref("/about/", "pt", has), "/pt/about/");
  assert.equal(localizeHref("/", "es", has), "/es/");
  assert.equal(localizeHref("/assets/diagram.png", "es", has), "/assets/diagram.png");
  assert.equal(localizeHref("https://example.com/posts/x/", "es", has), "https://example.com/posts/x/");
  assert.equal(localizeHref("#local", "es", has), "#local");
});

// ---------- second review ----------

test("non-YAML frontmatter is rejected without being evaluated", () => {
  globalThis.__i18nEvaluated = false;
  const js = goodEs.replace(/^---\n/, "---js\n{ title: (globalThis.__i18nEvaluated = true, 'x') }\n---\n---\n");
  assert.ok(validateTranslation(mdItem, js, sourceMd, opts).length > 0);
  write("src/content/blog/es/newer.md", "---js\n{ sourceHash: (globalThis.__i18nEvaluated = true, 'x') }\n---\nx\n");
  findWork({ root, locales: ["es"], maxPosts: 10 });
  assert.equal(globalThis.__i18nEvaluated, false);
});

test("HTML in a translated title or description is rejected", () => {
  for (const field of ["title", "description"]) {
    const bad = goodEs.replace(
      field === "title" ? 'title: "Docker: conceptos básicos"' : 'description: "Aprende Docker"',
      `${field}: "x</script><script>alert(1)</script>"`
    );
    assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), new RegExp(field));
  }
});

const richSource = srcWith(
  [
    "## Setup",
    "",
    "See [the docs](https://docs.example.com/) and ![diagram](/assets/d.png).",
    "",
    "```python",
    'def ping():',
    '    """Return pong."""',
    '    return "pong"  # reply',
    "```",
    "",
    "## Usage",
    "",
    "Run it. ".repeat(40),
  ].join("\n")
);
const richEs = withBody(
  goodEs,
  [
    "## Configuración",
    "",
    "Mira [la documentación](https://docs.example.com/) y ![diagrama](/assets/d.png).",
    "",
    "```python",
    'def ping():',
    '    """Devuelve pong."""',
    '    return "pong"  # respuesta',
    "```",
    "",
    "## Uso",
    "",
    "Ejecútalo. ".repeat(40),
  ].join("\n")
);

test("translated comments and docstrings in code are accepted", () => {
  assert.deepEqual(validateTranslation(mdItem, richEs, richSource, opts), []);
});

test("changed code is rejected", () => {
  const bad = richEs.replace('return "pong"', 'return "ping"');
  assert.match(validateTranslation(mdItem, bad, richSource, opts).join(), /code/);
});

test("dropped headings, images or links are rejected", () => {
  const cases = {
    heading: richEs.replace("## Uso\n", ""),
    image: richEs.replace(" y ![diagrama](/assets/d.png)", ""),
    link: richEs.replace("[la documentación](https://docs.example.com/)", "la documentación"),
  };
  for (const [what, bad] of Object.entries(cases)) {
    assert.ok(validateTranslation(mdItem, bad, richSource, opts).length > 0, what);
  }
});

test("a truncated translation is rejected", () => {
  const bad = richEs.replace("Ejecútalo. ".repeat(40), "Ejecútalo.");
  assert.match(validateTranslation(mdItem, bad, richSource, opts).join(), /short/);
});

test("a stamped file that is no longer valid YAML is not written", () => {
  const flow = goodNewerEs().replace(
    /^---\n[\s\S]*?\n---\n/,
    '---\n{author: Obed Macallums, pubDatetime: 2026-02-01T00:00:00Z, title: "Más nuevo", featured: false, draft: false, tags: [docker], description: "Sobre lo nuevo"}\n---\n'
  );
  stage("src/content/blog/es/newer.md", flow);
  const result = apply([newerItem()]);
  assert.equal(result.stamped.length, 0);
  assert.ok(!existsSync(join(root, "src/content/blog/es/newer.md")));
});

test("localizeHref handles nested post ids", () => {
  const has = slug => slug === "guides/intro";
  assert.equal(localizeHref("/posts/guides/intro/", "es", has), "/es/posts/guides/intro/");
  assert.equal(localizeHref("/posts/guides/other/", "es", has), "/posts/guides/other/");
  // Pagination differs per locale: stay on the English listing.
  assert.equal(localizeHref("/posts/2/", "es", has), "/posts/2/");
});

test("single-quoted docstrings may be translated too", () => {
  const src = richSource.replace('"""Return pong."""', "'''Return pong.'''");
  const es = richEs.replace('"""Devuelve pong."""', "'''Devuelve pong.'''");
  assert.deepEqual(validateTranslation(mdItem, es, src, opts), []);
  const bad = es.replace('return "pong"', 'return "pang"');
  assert.ok(validateTranslation(mdItem, bad, src, opts).length > 0);
});

// ---------- third review ----------

test("HTML hidden between unbalanced backticks is rejected", () => {
  const bad = withBody(goodEs, "Texto `` abierto.\n\n<mark>x</mark>\n\nCierre `` aquí.");
  assert.match(validateTranslation(mdItem, bad, sourceMd, opts).join(), /HTML/);
});

test("HTML the browser parses but a naive regex misses is rejected", () => {
  // Not a tag for CommonMark: rendered as escaped text, so it is harmless.
  const text = withBody(goodEs, "<script/src=//evil.example/x.js>");
  assert.doesNotMatch(validateTranslation(mdItem, text, sourceMd, opts).join(), /HTML/);
  for (const html of [
    "<script src=//evil.example/x.js></script>",
    "<details open ontoggle=alert(1)>",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    "<svg><a xlink:href=javascript:alert(1)>x</a></svg>",
  ]) {
    const bad = withBody(goodEs, html);
    assert.ok(validateTranslation(mdItem, bad, sourceMd, opts).length > 0, html);
  }
});

const codeSource = lang => code =>
  srcWith(["```" + lang, code, "```"].join("\n")).replace(
    /```bash\n# build the image\ndocker build \.\n```\n/,
    ""
  );

test("code checks keep shell options, indentation and data strings", () => {
  const cases = [
    ["bash", "uvicorn app:app --reload  # dev only", "uvicorn app:app  # solo desarrollo"],
    ["python", "def f():\n    return 1", "def f():\n  return 1"],
    ["python", 'SQL = """\nSELECT 1\n"""', 'SQL = """\nSELECT 2\n"""'],
    ["yaml", "image: app:1.0 # pinned", "image: app:2.0 # fijada"],
  ];
  for (const [lang, en, es] of cases) {
    const src = codeSource(lang)(en);
    const ok = goodEs
      .replace(/```bash\n# construir la imagen\ndocker build \.\n```\n/, "")
      .replace("Introducción.", `Introducción.\n\n\`\`\`${lang}\n${en}\n\`\`\``);
    const bad = ok.replace(en, es);
    assert.deepEqual(validateTranslation(mdItem, ok, src, opts), [], `${lang} unchanged`);
    assert.ok(validateTranslation(mdItem, bad, src, opts).length > 0, `${lang}: ${es}`);
  }
});

test("a code block fenced with tildes still counts", () => {
  const src = srcWith("~~~python\nprint(1)\n~~~");
  assert.ok(validateTranslation(mdItem, goodEs, src, opts).length > 0);
});

test("English sources in subfolders are found and their translations kept", () => {
  write("src/content/blog/guides/intro.md", post({ title: "Intro", date: "2026-05-01T00:00:00Z" }));
  write("src/content/blog/es/guides/intro.md", translation("guides/intro.md"));
  const work = findWork({ root, locales: ["es"], maxPosts: 10 });
  assert.ok(ids(work).includes("es:post:guides/intro"));
  assert.ok(!work.orphans.includes("src/content/blog/es/guides/intro.md"));
});

test("stamping never changes a multiline title", () => {
  const multi = goodEs.replace(
    'title: "Docker: conceptos básicos"',
    "title: >-\n  Docker: conceptos básicos\n  translatedAt: parte del título"
  );
  assert.deepEqual(validateTranslation(mdItem, multi, sourceMd, opts), []);
  const out = stampMarkdown(multi, meta);
  assert.equal(
    matter(out).data.title,
    "Docker: conceptos básicos translatedAt: parte del título"
  );
  assert.equal(matter(out).data.translatedAt, meta.translatedAt);
});

test("rendering a translation drops active content as a last line of defense", () => {
  const el = (tagName, properties = {}, children = []) => ({ type: "element", tagName, properties, children });
  const tree = {
    type: "root",
    children: [
      el("p", {}, [el("a", { href: "javascript:alert(1)" }, [{ type: "text", value: "x" }])]),
      el("script", { src: "//evil.example/x.js" }),
      el("iframe", { src: "https://evil.example/" }),
      el("img", { src: "/a.png", alt: "a", onError: "alert(1)" }),
      { type: "raw", value: "<script>alert(1)</script>" },
    ],
  };
  const run = file =>
    rehypeLocalizeLinks({ root, locales: ["es"], isPublished: () => true })()(structuredClone(tree), file);
  const translated = rehypeLocalizeLinks({ root, locales: ["es"], isPublished: () => true })()(
    structuredClone(tree),
    { path: "/repo/src/content/blog/es/post.md" }
  );
  const tags = [];
  const walk = n => { if (n.type === "element") tags.push(n.tagName); if (n.type === "raw") tags.push("#raw"); (n.children ?? []).forEach(walk); };
  walk(translated);
  assert.deepEqual(tags, ["p", "a", "img"]);
  assert.equal(translated.children[0].children[0].properties.href, "#");
  assert.ok(!("onError" in translated.children[1].properties));
  // English files are left alone.
  const english = structuredClone(tree);
  run({ path: "/repo/src/content/blog/post.md" });
  rehypeLocalizeLinks({ root, locales: ["es"], isPublished: () => true })()(english, { path: "/repo/src/content/blog/post.md" });
  assert.equal(english.children.length, 5);
});

test("localizeHref sends tag links to English when the locale lacks the tag", () => {
  const has = () => true;
  const hasTag = tag => tag === "docker";
  assert.equal(localizeHref("/tags/docker/", "es", has, hasTag), "/es/tags/docker/");
  assert.equal(localizeHref("/tags/kubernetes/", "es", has, hasTag), "/tags/kubernetes/");
  assert.equal(localizeHref("/tags/", "es", has, hasTag), "/es/tags/");
});

test("links to translations of unpublished posts stay in English", () => {
  write("src/content/blog/es/scheduled.md", "x");
  write("src/content/blog/es/live.md", "x");
  const tree = {
    type: "root",
    children: ["/posts/scheduled/", "/posts/live/"].map(href => ({
      type: "element",
      tagName: "a",
      properties: { href },
      children: [],
    })),
  };
  const out = rehypeLocalizeLinks({ root, locales: ["es"], isPublished: slug => slug === "live" })()(tree, {
    path: `${root}/src/content/blog/es/post.md`,
  });
  assert.deepEqual(
    out.children.map(a => a.properties.href),
    ["/posts/scheduled/", "/es/posts/live/"]
  );
});

// ---------- comments in plain-text blocks (Codex review 4, I3) ----------

const REPO = fileURLToPath(new URL("../..", import.meta.url));

test("translated comments in text and unlabelled blocks are accepted", () => {
  for (const name of [
    "gsplat-lidar-gaussian-splats.md",
    "agent-skills-mcp-python.md",
    "testing-python-pytest.md",
  ]) {
    const body = matter(
      readFileSync(join(REPO, "src/content/blog", name), "utf8").replace(/\r\n/g, "\n")
    ).content;
    // Translate the comments of text/unlabelled blocks only.
    let fence = null;
    const translated = body
      .split("\n")
      .map(line => {
        const marker = line.match(/^```(.*)$/);
        if (marker) {
          fence = fence === null ? marker[1].trim() : null;
          return line;
        }
        return fence !== null && ["", "text"].includes(fence)
          ? line.replace(/(\s)# .*$/, "$1# comentario traducido")
          : line;
      })
      .join("\n");
    assert.notEqual(translated, body, `${name}: fixture changed nothing`);
    assert.deepEqual(validateBody(translated, body, "es"), [], name);
  }
});

test("text blocks still reject changed content outside comments", () => {
  const src = srcWith("```text\ndata/\n├── scan.laz          # point cloud\n```");
  const es = withBody(goodEs, "```text\ndata/\n├── scan.las          # nube de puntos\n```");
  assert.match(validateTranslation(mdItem, es, src, opts).join(), /code block/);
});

// ---------- Codex review 4: remaining important findings ----------

test("raw HTML code samples must match the source", () => {
  const bad = withBody(goodEs, "<pre><code>print(42)</code></pre>");
  assert.ok(validateTranslation(mdItem, bad, sourceMd, opts).length > 0);
  const src = srcWith("<pre><code>print(42)</code></pre>");
  const same = withBody(goodEs, "<pre><code>print(42)</code></pre>");
  const changed = withBody(goodEs, "<pre><code>print(43)</code></pre>");
  assert.deepEqual(validateTranslation(mdItem, same, src, opts), []);
  assert.ok(validateTranslation(mdItem, changed, src, opts).length > 0);
});

test("comment markers inside strings are code, not comments", () => {
  const block = (lang, code) => `\`\`\`${lang}\n${code}\n\`\`\``;
  const cases = [
    ["python", 'x = "a # one"', 'x = "a # two"'],
    ["js", 'const u = "http://a // one";', 'const u = "http://a // two";'],
    ["bash", "echo 'a # one'", "echo 'a # two'"],
    ["python", 'q = (\n    """SELECT 1"""\n)', 'q = (\n    """SELECT 2"""\n)'],
  ];
  for (const [lang, en, es] of cases) {
    const src = srcWith(block(lang, en));
    const bad = withBody(goodEs, block(lang, es));
    assert.match(validateTranslation(mdItem, bad, src, opts).join(), /code block/, `${lang}: ${es}`);
  }
  // A real comment after a string may still be translated.
  const src = srcWith(block("python", 'x = "a # b"  # the value'));
  const ok = withBody(goodEs, block("python", 'x = "a # b"  # el valor'));
  assert.doesNotMatch(validateTranslation(mdItem, ok, src, opts).join(), /code block/);
  // Docstrings: the first statement of a def may be translated.
  const doc = srcWith(block("python", 'def f():\n    """Return one."""\n    return 1'));
  const docEs = withBody(goodEs, block("python", 'def f():\n    """Devuelve uno."""\n    return 1'));
  assert.doesNotMatch(validateTranslation(mdItem, docEs, doc, opts).join(), /code block/);
});

test("an HTML image that disappears is rejected", () => {
  const src = srcWith('<img src="/assets/dev.svg" alt="dev">');
  const bad = withBody(goodEs, '<a href="/assets/dev.svg">dev</a>');
  assert.ok(validateTranslation(mdItem, bad, src, opts).length > 0);
});

test("a repeated link that disappears is rejected", () => {
  const src = srcWith("[a](https://x.example/) and [b](https://x.example/)");
  const bad = withBody(goodEs, "[a](https://x.example/) y b");
  assert.match(validateTranslation(mdItem, bad, src, opts).join(), /link/);
});

test("inline code that disappears is rejected", () => {
  const src = srcWith("Run `npm ci` and then `npm test`.");
  const bad = withBody(goodEs, "Ejecuta `npm ci` y luego las pruebas.");
  assert.match(validateTranslation(mdItem, bad, src, opts).join(), /inline code/);
});

test("tag pagination links stay in English", () => {
  const has = () => true;
  assert.equal(localizeHref("/tags/fastapi/2/", "es", has, () => true), "/tags/fastapi/2/");
  assert.equal(localizeHref("/tags/fastapi/", "es", has, () => true), "/es/tags/fastapi/");
});

test("englishPostId drops a trailing index like Astro", () => {
  assert.equal(englishPostId("guides/index.md", {}), "guides");
  assert.equal(englishPostId("index.md", {}), "index");
  assert.equal(englishPostId("guides/Intro Post.md", {}), "guides/intro-post");
});

test("a module docstring after leading comments may be translated", () => {
  const block = code => `\`\`\`python\n${code}\n\`\`\``;
  const src = srcWith(block('# scripts/summarize.py\n"""Summarize feedback.\n\nUsage: python summarize.py\n"""\nimport json'));
  const es = withBody(goodEs, block('# scripts/summarize.py\n"""Resume el feedback.\n\nUso: python summarize.py\n"""\nimport json'));
  assert.doesNotMatch(validateTranslation(mdItem, es, src, opts).join(), /code block/);
});

test("a docstring after a triple-quoted SQL string may be translated", () => {
  const block = code => `\`\`\`python\n${code}\n\`\`\``;
  const code = doc =>
    `def setup(db):\n    """Create the table."""\n    db.execute("""\n        CREATE TABLE t (id INTEGER)\n    """)\n\ndef test_insert(db):\n    """${doc}"""\n    db.execute("INSERT INTO t VALUES (1)")`;
  const src = srcWith(block(code("Test inserting a row.")));
  const es = withBody(goodEs, block(code("Prueba la inserción de una fila.")));
  assert.doesNotMatch(validateTranslation(mdItem, es, src, opts).join(), /code block/);
});

test("a changed triple-quoted SQL string is still rejected", () => {
  const block = code => `\`\`\`python\n${code}\n\`\`\``;
  const code = sql => `def setup(db):\n    """Create the table."""\n    db.execute("""\n        ${sql}\n    """)`;
  const src = srcWith(block(code("CREATE TABLE t (id INTEGER)")));
  const es = withBody(goodEs, block(code("DROP TABLE t")));
  assert.match(validateTranslation(mdItem, es, src, opts).join(), /code block/);
});

test("headingIds slugs headings like Astro", () => {
  assert.deepEqual(
    headingIds("## Installation\n\n### Empty `modDatetime` changes\n\n## Installation\n\n## Año y más -"),
    ["installation", "empty-moddatetime-changes", "installation-1", "año-y-más--"]
  );
});

test("fragment links in translations point to the translated heading", () => {
  const guide = "---\ntitle: Guide\n---\n\n## Setup\n\n## Empty values\n";
  const other = "---\ntitle: Other\n---\n\n## Notes\n";
  write("src/content/blog/guide.md", guide);
  write("src/content/blog/es/guide.md", `---\ntitle: Guía\ntranslationOf: "guide"\nsourceHash: "${sha256(guide)}"\n---\n\n## Configuración\n\n## Valores vacíos\n`);
  write("src/content/blog/other.md", other);
  write("src/content/blog/es/other.md", `---\ntitle: Otro\ntranslationOf: "other"\nsourceHash: "${sha256(other)}"\n---\n\n## Notas\n`);
  const link = href => ({ type: "element", tagName: "a", properties: { href }, children: [] });
  const tree = {
    type: "root",
    children: [link("#empty-values"), link("#unknown"), link("/posts/other/#notes"), link("/posts/guide/#setup")],
  };
  const sources = { guide: join(root, "src/content/blog/guide.md"), other: join(root, "src/content/blog/other.md") };
  const out = rehypeLocalizeLinks({
    root,
    locales: ["es"],
    englishSource: (kind, id) => (kind === "post" ? sources[id] : undefined),
  })()(tree, {
    path: join(root, "src/content/blog/es/guide.md"),
    data: { astro: { frontmatter: { translationOf: "guide" } } },
  });
  assert.deepEqual(
    out.children.map(a => a.properties.href),
    ["#valores-vacíos", "#unknown", "/es/posts/other/#notas", "/es/posts/guide/#configuración"]
  );
});

const pyBlock = code => `\`\`\`python\n${code}\n\`\`\``;
const pyCheck = (srcCode, esCode) =>
  validateTranslation(mdItem, withBody(goodEs, pyBlock(esCode)), srcWith(pyBlock(srcCode)), opts).join();

test("a triple-quoted dict value is code, not a docstring", () => {
  const code = v => `data = {\n    "key":\n    """${v}""",\n}`;
  assert.match(pyCheck(code("safe"), code("changed")), /code block/);
});

test("a triple-quoted string after a block opener that is not def or class is code", () => {
  const code = v => `if True:\n    """${v}"""\n    run()`;
  assert.match(pyCheck(code("safe"), code("changed")), /code block/);
});

test("triple quotes inside a comment do not hide the next docstring", () => {
  const code = (c, d) => `# Example: """\n# ${c}\ndef f():\n    """${d}"""\n    return 1`;
  assert.doesNotMatch(pyCheck(code("note", "Return one."), code("nota", "Devuelve uno.")), /code block/);
});

test("prefixed docstrings may be translated, prefixed strings may not change", () => {
  const doc = d => `def f():\n    r"""${d}"""\n    return 1`;
  assert.doesNotMatch(pyCheck(doc("Raw doc."), doc("Doc crudo.")), /code block/);
  const fstr = v => `def f(x):\n    return f"""${v} {x}"""`;
  assert.match(pyCheck(fstr("value"), fstr("valor")), /code block/);
});

test("class and async def docstrings may be translated; multi-line headers too", () => {
  const code = (a, b) =>
    `class A:\n    """${a}"""\n\n    async def run(\n        self, x: dict = {"k": 1},\n    ) -> None:\n        """${b}"""\n        await go(x)`;
  assert.doesNotMatch(pyCheck(code("A thing.", "Run it."), code("Una cosa.", "Ejecútalo.")), /code block/);
});

test("headingIds applies smartypants like Astro", () => {
  assert.deepEqual(headingIds('## Uno -- dos\n\n## "Quoted" words...'), ["uno--dos", "quoted-words"]);
});

const fragmentSetup = ({ hash } = {}) => {
  const en = "---\ntitle: Guide\n---\n\n## Setup\n\n## Empty values\n";
  write("src/content/blog/guides/setup.md", en);
  write(
    "src/content/blog/es/guides/setup.md",
    `---\ntitle: Guía\ntranslationOf: "guides/setup"\nsourceHash: "${hash ?? sha256(en)}"\n---\n\n## Configuración\n\n## Valores vacíos\n`
  );
  return rehypeLocalizeLinks({
    root,
    locales: ["es"],
    englishSource: (kind, id) => (kind === "post" && id === "guides/setup" ? join(root, "src/content/blog/guides/setup.md") : undefined),
  })();
};
const fragmentRun = (plugin, hrefs, frontmatter = { translationOf: "guides/setup" }) =>
  plugin(
    { type: "root", children: hrefs.map(href => ({ type: "element", tagName: "a", properties: { href }, children: [] })) },
    { path: join(root, "src/content/blog/es/guides/setup.md"), data: { astro: { frontmatter } } }
  ).children.map(a => a.properties.href);

test("fragment links map nested slugs", () => {
  assert.deepEqual(fragmentRun(fragmentSetup(), ["#empty-values", "/posts/guides/setup/#setup"]), [
    "#valores-vacíos",
    "/es/posts/guides/setup/#configuración",
  ]);
});

test("fragment links into a stale translation lead to the English page", () => {
  assert.deepEqual(
    fragmentRun(fragmentSetup({ hash: "0".repeat(64) }), ["#empty-values", "/posts/guides/setup/#setup", "/posts/guides/setup/"]),
    ["/posts/guides/setup/#empty-values", "/posts/guides/setup/#setup", "/es/posts/guides/setup/"]
  );
});

test("fragment links are not mapped without translationOf", () => {
  assert.deepEqual(fragmentRun(fragmentSetup(), ["#empty-values"], {}), ["#empty-values"]);
});

test("unreadable fragment targets keep the link", () => {
  const plugin = fragmentSetup();
  mkdirSync(join(root, "src/content/pages/es/about.md"), { recursive: true });
  // Nothing to verify the anchor against: the localized link stays.
  assert.deepEqual(fragmentRun(plugin, ["/about/#intro", "/posts/bad%ZZ/#x", "/tags/bad%ZZ/"]), [
    "/es/about/#intro",
    "/posts/bad%ZZ/#x",
    "/tags/bad%ZZ/",
  ]);
});

test("headingIds counts only Markdown headings, like Astro", () => {
  assert.deepEqual(headingIds("<h2>Setup</h2>\n\n## Setup\n\n## Use <kbd>Ctrl</kbd>"), ["setup", "use-ctrl"]);
});

test("triple-quoted string whitespace and bytes docstrings are code", () => {
  assert.match(pyCheck('x = """a \nb"""', 'x = """a\nb"""'), /code block/);
  assert.match(pyCheck('x = """a\n\nb"""', 'x = """a\nb"""'), /code block/);
  assert.match(pyCheck('b"Documentation"\nx = 1', 'b"Documentación"\nx = 1'), /code block/);
  assert.match(pyCheck('"Documentation"\nx = 1', '"""Unterminated\nx = 1'), /code block/);
});

test("nested f-string quotes cannot hide code changes", () => {
  assert.match(pyCheck('x = f"{ "#" + "A" }"', 'x = f"{ "#" + "B" }"'), /code block/);
});

test("Python docstrings found by the parser may be translated", () => {
  assert.doesNotMatch(pyCheck('class A: """Old"""', 'class A: """Viejo"""'), /code block/);
  assert.doesNotMatch(pyCheck('def f():\n    """Old"""; x = 1', 'def f():\n    """Viejo"""; x = 1'), /code block/);
  assert.doesNotMatch(pyCheck('def f():\n\t("Old"\n\t " text")', 'def f():\n\t("Viejo"\n\t " texto")'), /code block/);
  assert.match(pyCheck('def f():\n    """Old"""; x = 1', 'def f():\n    """Viejo"""; x = 2'), /code block/);
});

test("comment markers inside strings are code in every language", () => {
  const block = (lang, code) => `\`\`\`${lang}\n${code}\n\`\`\``;
  const check = (lang, a, b) =>
    validateTranslation(mdItem, withBody(goodEs, block(lang, b)), srcWith(block(lang, a)), opts).join();
  assert.match(check("js", 'const s = "/* old */";', 'const s = "/* new */";'), /code block/);
  assert.match(check("yaml", 'key: "a # b"', 'key: "a # c"'), /code block/);
  assert.match(check("js", "const s = `a \n\nb`;", "const s = `a\nb`;"), /code block/);
  assert.doesNotMatch(check("js", "// note\nconst a = 1; /* why */\n", "// nota\n// más\nconst a = 1; /* por qué */\n"), /code block/);
  assert.doesNotMatch(check("yaml", "name: it's # owner\nport: 80 # http", "name: it's # owner\nport: 80 # http interno"), /code block/);
});

const langCheck = (lang, a, b) => {
  const block = code => `\`\`\`${lang}\n${code}\n\`\`\``;
  return validateTranslation(mdItem, withBody(goodEs, block(b)), srcWith(block(a)), opts).join();
};

test("whitespace-only lines inside Python strings are code", () => {
  assert.match(pyCheck('x = """a\n  \nb"""', 'x = """a\n\nb"""'), /code block/);
  assert.match(pyCheck('    x = """a\n  \nb"""', '    x = """a\n\nb"""'), /code block/);
});

test("debug f-strings are compared as written", () => {
  assert.match(pyCheck('print(f"{x=}")', 'print(f"{x = }")'), /code block/);
});

test("a dedented translated comment does not hide an indented snippet's docstring", () => {
  assert.doesNotMatch(
    pyCheck('    # A note\n    def f():\n        """Doc."""\n        return 1', '# Una nota\n    def f():\n        """Texto."""\n        return 1'),
    /code block/
  );
});

test("YAML block scalars are text, not comments", () => {
  assert.match(langCheck("yaml", "label: |\n  Save # draft\nport: 80", "label: |\n  Save # final\nport: 80"), /code block/);
  assert.match(langCheck("yaml", "run: >-\n  echo a # b\n  echo c", "run: >-\n  echo a # z\n  echo c"), /code block/);
  assert.doesNotMatch(langCheck("yaml", "label: | # keep\n  Save\nport: 80 # http", "label: | # guardar\n  Save\nport: 80 # http interno"), /code block/);
});

test("shell heredocs are text, not comments", () => {
  assert.match(langCheck("bash", "cat <<EOF > a.conf\n# keep this\nEOF\necho hi # greet", "cat <<EOF > a.conf\n# cambiado\nEOF\necho hi # greet"), /code block/);
  assert.doesNotMatch(langCheck("bash", "cat <<'EOF' > a\nx\nEOF\necho hi # greet", "cat <<'EOF' > a\nx\nEOF\necho hi # saludo"), /code block/);
});

test("removing a block comment keeps its line break", () => {
  assert.match(langCheck("js", "function f() { return /*\n note */ 1; }", "function f() { return 1; }"), /code block/);
  assert.doesNotMatch(langCheck("js", "/**\n * Adds.\n */\nconst a = 1;", "/**\n * Suma.\n * Dos líneas.\n */\nconst a = 1;"), /code block/);
});

test("line comments right after code may be translated", () => {
  assert.doesNotMatch(langCheck("js", "let a=1;// note", "let a=1;// nota"), /code block/);
  assert.doesNotMatch(langCheck("sql", "SELECT 1;-- note", "SELECT 1;-- nota"), /code block/);
});

test("raw HTML headings make translated fragment links fall back to English", () => {
  const en = "---\ntitle: Raw\n---\n\n<h2>Setup</h2>\n\n## Setup\n";
  write("src/content/blog/raw.md", en);
  write("src/content/blog/es/raw.md", `---\ntitle: Crudo\ntranslationOf: "raw"\nsourceHash: "${sha256(en)}"\n---\n\n<h2>Inicio</h2>\n\n## Configuración\n`);
  const out = rehypeLocalizeLinks({
    root,
    locales: ["es"],
    englishSource: (kind, id) => (id === "raw" ? join(root, "src/content/blog/raw.md") : undefined),
  })()(
    { type: "root", children: [{ type: "element", tagName: "a", properties: { href: "#setup" }, children: [] }] },
    { path: join(root, "src/content/blog/es/raw.md"), data: { astro: { frontmatter: { translationOf: "raw" } } } }
  );
  assert.equal(out.children[0].properties.href, "/posts/raw/#setup");
});

test("fallback to the English page keeps the query", () => {
  assert.deepEqual(
    fragmentRun(fragmentSetup({ hash: "0".repeat(64) }), ["/posts/guides/setup/?view=full#setup"]),
    ["/posts/guides/setup/?view=full#setup"]
  );
});

test("YAML escapes inside quoted scalars do not end the string", () => {
  assert.match(langCheck("yaml", 'message: "Say \\" # hello"', 'message: "Say \\" # hola"'), /code block/);
  assert.match(langCheck("yaml", "message: 'it''s # hello'", "message: 'it''s # hola'"), /code block/);
  assert.match(langCheck("yaml", 'message: "a\n  # b"', 'message: "a\n  # c"'), /code block/);
});

test("JS regex literals and unterminated block comments are code", () => {
  assert.match(langCheck("js", "const pattern = /[/*]/;\nconst value = 'hello';", "const pattern = /[/*]/;\nconst value = 'hola';"), /code block/);
  assert.match(langCheck("css", "a { color: red; } /* open\nb { color: blue; }", "a { color: red; } /* open\nb { color: green; }"), /code block/);
  assert.doesNotMatch(langCheck("js", "const r = a / b; // ratio\nconst s = /x\\/y/g; // path", "const r = a / b; // razón\nconst s = /x\\/y/g; // ruta"), /code block/);
});

test("every heredoc of a line is text", () => {
  assert.match(langCheck("bash", "cat <<A <<B\nx\nA\n# hello\nB", "cat <<A <<B\nx\nA\n# hola\nB"), /code block/);
  assert.match(langCheck("bash", "cat <<\\EOF\n# hello\nEOF", "cat <<\\EOF\n# hola\nEOF"), /code block/);
});

test("MySQL -- needs a space to start a comment", () => {
  assert.match(langCheck("mysql", "SELECT 10--2 AS total;", "SELECT 10--3 AS total;"), /code block/);
  assert.doesNotMatch(langCheck("mysql", "SELECT 1; -- one", "SELECT 1; -- uno"), /code block/);
});

test("// after an identifier is a comment, not after a URL scheme", () => {
  assert.doesNotMatch(langCheck("js", "run(x)// note\nx// other", "run(x)// nota\nx// otra"), /code block/);
  assert.match(langCheck("go", 'u := url(file:///a)\nv := 1', 'u := url(file:///b)\nv := 1'), /code block/);
});

test("fragment links that exist in the translated page are kept, even when it is stale", () => {
  const plugin = fragmentSetup({ hash: "0".repeat(64) });
  assert.deepEqual(fragmentRun(plugin, ["#configuración", "#valores-vacíos", "#setup", "#nowhere"]), [
    "#configuración",
    "#valores-vacíos",
    "/posts/guides/setup/#setup",
    "#nowhere",
  ]);
});

test("JS comments come from the TypeScript parser", () => {
  assert.match(langCheck("js", "if (ready) /[//]old/.test(path);", "if (ready) /[//]new/.test(path);"), /code block/);
  assert.match(langCheck("jsx", "const a = <p>retry//old</p>;", "const a = <p>retry//new</p>;"), /code block/);
  assert.doesNotMatch(
    langCheck("tsx", "// note\nconst a = <p>hi</p>; /* why */\nconst b: number = 1; // one", "// nota\nconst a = <p>hi</p>; /* por qué */\nconst b: number = 1; // uno"),
    /code block/
  );
  // Code TypeScript cannot parse must match exactly.
  assert.match(langCheck("js", "const a = {\n  // note\n  ...\n};", "const a = {\n  // nota\n  ...\n};"), /code block/);
});

test("YAML comments come from the YAML lexer", () => {
  assert.match(langCheck("yaml", 'label: !!str "retry # old"', 'label: !!str "retry # new"'), /code block/);
  assert.match(langCheck("yaml", "anchor: &a plain # x\nref: *a", "anchor: &a plain # y\nref: *b"), /code block/);
  assert.doesNotMatch(langCheck("yaml", "# top\nkey: value # note\nlist:\n  - a # first", "# arriba\nkey: value # nota\nlist:\n  - a # primero"), /code block/);
});

test("SQL -- needs a space after it in every dialect", () => {
  assert.match(langCheck("sql", "SELECT 10--2;", "SELECT 10--3;"), /code block/);
  assert.doesNotMatch(langCheck("sql", "SELECT 1; -- one", "SELECT 1; -- uno"), /code block/);
});

test("shell: quoted text and multi-line strings are code; heredocs only outside quotes", () => {
  assert.doesNotMatch(langCheck("bash", "printf '%s\\n' '<<EOF'\n# note", "printf '%s\\n' '<<EOF'\n# nota"), /code block/);
  assert.match(langCheck("bash", "cat <<'END-CONFIG'\n# keep\nEND-CONFIG", "cat <<'END-CONFIG'\n# changed\nEND-CONFIG"), /code block/);
  assert.match(langCheck("bash", 'echo "a\n# b"', 'echo "a\n# c"'), /code block/);
  assert.match(langCheck("bash", 'echo "$(date "+%F") # old"', 'echo "$(date "+%F") # new"'), /code block/);
});

test("Dockerfile comments only start lines", () => {
  assert.match(langCheck("dockerfile", "RUN echo a # b", "RUN echo a # c"), /code block/);
  assert.doesNotMatch(langCheck("dockerfile", "# base\nFROM python:3.12", "# base en español\nFROM python:3.12"), /code block/);
});

test("fragment links to explicit ids fall back to English when the stale translation lacks them", () => {
  const en = '---\ntitle: Setup\n---\n\n## Setup\n\n<span id="install"></span>\n';
  write("src/content/blog/setup.md", en);
  write("src/content/blog/es/setup.md", '---\ntitle: Config\ntranslationOf: "setup"\nsourceHash: "stale"\n---\n\n## Configuración\n');
  const out = rehypeLocalizeLinks({
    root,
    locales: ["es"],
    englishSource: (kind, id) => (id === "setup" ? join(root, "src/content/blog/setup.md") : undefined),
  })()(
    { type: "root", children: [{ type: "element", tagName: "a", properties: { href: "/posts/setup/#install" }, children: [] }] },
    { path: join(root, "src/content/blog/es/other.md"), data: { astro: { frontmatter: { translationOf: "other" } } } }
  );
  assert.equal(out.children[0].properties.href, "/posts/setup/#install");
});
