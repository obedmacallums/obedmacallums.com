import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import sitemap from "@astrojs/sitemap";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SITE } from "./src/config";
import localesConfig from "./src/i18n/locales.json";
import { rehypeLocalizeLinks } from "./src/i18n/links.mjs";

const localeEntries = Object.entries(localesConfig.locales);
const translatedLocales = localeEntries
  .map(([code]) => code)
  .filter(code => code !== localesConfig.defaultLocale);
const root = fileURLToPath(new URL(".", import.meta.url));

// Until a locale's About page is translated it serves the English text with
// noindex: keep it out of the sitemap (and so out of its hreflang links).
const untranslatedAbout = new Set(
  translatedLocales
    .filter(code => !existsSync(`${root}src/content/pages/${code}/about.md`))
    .map(code => new URL(`/${code}/about/`, SITE.website).href)
);

// remark-toc/remark-collapse match this case-insensitively against headings.
const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tocHeading = [
  "(table[ -]of[ -])?contents?|toc",
  ...localeEntries.map(([, meta]) => escapeRegExp(meta.tocHeading)),
].join("|");

// remark-collapse labels the <details> with this; match the heading to its locale.
const tocSummary = (heading: string) => {
  const meta = localeEntries.find(
    ([, m]) => m.tocHeading.toLowerCase() === heading.trim().toLowerCase()
  )?.[1];
  const template = meta?.tocSummary ?? localesConfig.locales.en.tocSummary;
  return template.replace("{heading}", heading);
};

// https://astro.build/config
export default defineConfig({
  site: SITE.website,
  i18n: {
    defaultLocale: localesConfig.defaultLocale,
    locales: localeEntries.map(([code]) => code),
    routing: { prefixDefaultLocale: false },
  },
  integrations: [
    react(),
    sitemap({
      filter: page => !untranslatedAbout.has(page),
      i18n: {
        defaultLocale: localesConfig.defaultLocale,
        locales: Object.fromEntries(
          localeEntries.map(([code, meta]) => [code, meta.hreflang])
        ),
      },
    }),
  ],
  markdown: {
    remarkPlugins: [
      [remarkToc, { heading: tocHeading }],
      [remarkCollapse, { test: tocHeading, summary: tocSummary }],
    ],
    // Translations link to other posts in their language only when it exists.
    rehypePlugins: [rehypeLocalizeLinks({ root, locales: translatedLocales })],
    shikiConfig: {
      // For more themes, visit https://shiki.style/themes
      themes: { light: "min-light", dark: "night-owl" },
      wrap: true,
    },
  },
  vite: {
    optimizeDeps: {
      exclude: ["@resvg/resvg-js"],
    },
  },
  scopedStyleStrategy: "where",
});
