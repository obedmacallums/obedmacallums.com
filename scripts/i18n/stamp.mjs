#!/usr/bin/env node
// Validates and stamps the translations listed in a stale.mjs work file.
// Usage: node scripts/i18n/stamp.mjs <work.json>
//   valid    → translationOf/sourceHash/translatedAt written into the file
//   invalid  → file deleted (retried on the next run) with a ::warning::
//   missing  → ::warning:: only
// Always exits 0 so one bad translation never blocks the others.
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stampJson, stampMarkdown, validateTranslation } from "./lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workFile = process.argv[2];
if (!workFile) {
  console.error("usage: stamp.mjs <work.json>");
  process.exit(2);
}

const { pending = [] } = JSON.parse(readFileSync(workFile, "utf8"));
const { locales } = JSON.parse(
  readFileSync(join(root, "src/i18n/locales.json"), "utf8")
);
const translatedAt = new Date().toISOString();
const counts = { stamped: 0, rejected: 0, missing: 0 };

for (const item of pending) {
  const target = join(root, item.target);
  if (!existsSync(target)) {
    counts.missing++;
    console.log(`::warning title=Translation missing::${item.target} was not generated`);
    continue;
  }
  const content = readFileSync(target, "utf8");
  const source = readFileSync(join(root, item.source), "utf8");
  const errors = validateTranslation(item, content, source, {
    tocHeading: locales[item.locale]?.tocHeading,
  });
  if (errors.length > 0) {
    counts.rejected++;
    rmSync(target);
    console.log(
      `::warning title=Translation rejected::${item.target}: ${errors.join("; ")}`
    );
    continue;
  }
  const meta = { translationOf: item.id, sourceHash: item.hash, translatedAt };
  writeFileSync(
    target,
    item.kind === "ui" ? stampJson(content, meta) : stampMarkdown(content, meta)
  );
  counts.stamped++;
}

const summary = `stamped=${counts.stamped} rejected=${counts.rejected} missing=${counts.missing}`;
console.log(summary);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `stamped=${counts.stamped}\n`);
}
