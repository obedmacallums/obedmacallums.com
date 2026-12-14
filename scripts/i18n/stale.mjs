#!/usr/bin/env node
// Prints the translation work as JSON: { "pending": [...], "orphans": [...] }.
// Usage: node scripts/i18n/stale.mjs [--locales es,pt] [--max-posts 8] [--prune]
//   --prune  deletes orphaned translations (source deleted or now a draft).
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { findWork } from "./lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const config = JSON.parse(
  readFileSync(join(root, "src/i18n/locales.json"), "utf8")
);

const { values } = parseArgs({
  options: {
    locales: { type: "string" },
    "max-posts": { type: "string", default: "8" },
    prune: { type: "boolean", default: false },
  },
});

const locales = values.locales
  ? values.locales.split(",").map(l => l.trim()).filter(Boolean)
  : Object.keys(config.locales).filter(l => l !== config.defaultLocale);

const maxPosts = Number(values["max-posts"]);
if (!Number.isInteger(maxPosts) || maxPosts < 0) {
  console.error(`--max-posts must be a non-negative integer`);
  process.exit(2);
}

const work = findWork({ root, locales, maxPosts });

if (values.prune) {
  for (const orphan of work.orphans) {
    rmSync(join(root, orphan));
    console.error(`pruned ${orphan}`);
  }
}

console.log(JSON.stringify(work, null, 2));
