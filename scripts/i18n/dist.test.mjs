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
