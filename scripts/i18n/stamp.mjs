#!/usr/bin/env node
// Validates the staged translations listed in a stale.mjs work file and
// writes the valid ones, stamped, into the repository.
// Usage: node scripts/i18n/stamp.mjs <work.json> <staged-dir>
//   <staged-dir> mirrors repo paths (staged/src/content/blog/es/x.md); only
//   the targets listed in the work file are read from it.
//   valid    → written to its target with translationOf/sourceHash/translatedAt
//   invalid, missing, or source changed since detection
//            → ::warning::, the published translation (if any) is kept as is
// Always exits 0 so one bad translation never blocks the others.
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyTranslations } from "./lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const [workFile, stagedDir] = process.argv.slice(2);
if (!workFile || !stagedDir) {
  console.error("usage: stamp.mjs <work.json> <staged-dir>");
  process.exit(2);
}

const { pending = [] } = JSON.parse(readFileSync(workFile, "utf8"));
const { locales } = JSON.parse(
  readFileSync(join(root, "src/i18n/locales.json"), "utf8")
);

const result = applyTranslations({
  root,
  pending,
  stagedDir: resolve(stagedDir),
  locales,
  translatedAt: new Date().toISOString(),
});

const titles = {
  rejected: "Translation rejected",
  missing: "Translation missing",
  skipped: "Translation skipped",
};
for (const [kind, title] of Object.entries(titles)) {
  for (const { target, reason } of result[kind]) {
    console.log(`::warning title=${title}::${target}: ${reason}`);
  }
}
for (const target of result.stamped) console.log(`stamped ${target}`);

const counts = Object.entries(result)
  .map(([kind, list]) => `${kind}=${list.length}`)
  .join(" ");
console.log(counts);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `stamped=${result.stamped.length}\n`);
}
