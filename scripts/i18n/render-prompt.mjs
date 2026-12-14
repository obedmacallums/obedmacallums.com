#!/usr/bin/env node
// Prints the translation prompt for one locale of a stale.mjs work file,
// or nothing when that locale has no pending work.
// Usage: node scripts/i18n/render-prompt.mjs <work.json> <locale>
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Translators write here; the workflow collects only the listed targets.
const STAGING_DIR = ".i18n-out";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const [workFile, locale] = process.argv.slice(2);
if (!workFile || !locale) {
  console.error("usage: render-prompt.mjs <work.json> <locale>");
  process.exit(2);
}

const { locales } = JSON.parse(
  readFileSync(join(root, "src/i18n/locales.json"), "utf8")
);
const meta = locales[locale];
if (!meta) {
  console.error(`unknown locale "${locale}"`);
  process.exit(2);
}

const { pending = [] } = JSON.parse(readFileSync(workFile, "utf8"));
const items = pending.filter(item => item.locale === locale);
if (items.length === 0) process.exit(0);

const values = {
  LANGUAGE: meta.promptName,
  LOCALE: locale,
  TOC_HEADING: meta.tocHeading,
  ITEMS: items
    .map(item => `- ${item.kind} ${item.source} → ${STAGING_DIR}/${item.target}`)
    .join("\n"),
};

const template = readFileSync(join(here, "translate-prompt.md"), "utf8");
process.stdout.write(
  template.replace(/\{\{(\w+)\}\}/g, (match, name) => values[name] ?? match)
);
