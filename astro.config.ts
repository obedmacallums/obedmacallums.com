import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import sitemap from "@astrojs/sitemap";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SITE } from "./src/config";
import localesConfig from "./src/i18n/locales.json";
import { rehypeLocalizeLinks } from "./src/i18n/links.mjs";
import { listSources, parseFrontmatter } from "./scripts/i18n/lib.mjs";
import { slugifyStr } from "./src/utils/slugify";

const localeEntries = Object.entries(localesConfig.locales);
const translatedLocales = localeEntries
  .map(([code]) => code)
  .filter(code => code !== localesConfig.defaultLocale);
const root = fileURLToPath(new URL(".", import.meta.url));

// English posts that are published (not draft, not scheduled), as postFilter
// decides, and the tag slugs each locale has a page for: links inside
// translations only point to localized pages that exist.
const sources = listSources(root);
const sourceFiles = new Map(
  sources.map(s => [`${s.kind}:${s.id}`, `${root}${s.path}`])
);
const publishedPosts = new Set(
  sources
    .filter(
      s =>
        s.kind === "post" &&
        !s.draft &&
        Date.now() > s.date - SITE.scheduledPostMargin
    )
    .map(s => s.id)
);
const localeTags = Object.fromEntries(
  translatedLocales.map(code => {
    const dir = `${root}src/content/blog/${code}`;
    const tags = new Set<string>();
    if (existsSync(dir)) {
      for (const entry of readdirSync(dir, { recursive: true })) {
        const file = String(entry);
        if (!file.endsWith(".md")) continue;
        const { data } = parseFrontmatter(
          readFileSync(`${dir}/${file}`, "utf8")
        );
        const slug =
          data.translationOf ?? file.replace(/\\/g, "/").replace(/\.md$/, "");
        if (!publishedPosts.has(slug)) continue;
        for (const tag of data.tags ?? ["others"]) tags.add(slugifyStr(tag));
      }
    }
    return [code, tags];
  })
);

// Until a locale's About page is translated it serves the English text with
// noindex: keep it out of the sitemap (and so out of its hreflang links).
const untranslatedAbout = new Set(
  translatedLocales
    .filter(code => !existsSync(`${root}src/content/pages/${code}/about.md`))
    .map(code => new URL(`/${code}/about/`, SITE.website).href)
);

// Pages 2+ of the /posts/ listing are noindex (see src/layouts/Posts.astro):
// keep them out of the sitemap too.
const isPostsPagination = (page: string) =>
  /\/posts\/\d+\/$/.test(new URL(page).pathname);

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
      filter: page =>
        !untranslatedAbout.has(page) && !isPostsPagination(page),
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
    rehypePlugins: [
      rehypeLocalizeLinks({
        root,
        locales: translatedLocales,
        isPublished: (slug: string) => publishedPosts.has(slug),
        localeTags,
        englishSource: (kind: string, id: string) =>
          sourceFiles.get(`${kind}:${id}`),
      }),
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
