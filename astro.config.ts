import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import sitemap from "@astrojs/sitemap";
import { SITE } from "./src/config";
import localesConfig from "./src/i18n/locales.json";

const localeEntries = Object.entries(localesConfig.locales);

// remark-toc/remark-collapse match this case-insensitively against headings.
const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tocHeading = [
  "(table[ -]of[ -])?contents?|toc",
  ...localeEntries.map(([, meta]) => escapeRegExp(meta.tocHeading)),
].join("|");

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
      [remarkCollapse, { test: tocHeading }],
    ],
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
