import { getCollection, type CollectionEntry } from "astro:content";
import {
  DEFAULT_LOCALE,
  LOCALES,
  TRANSLATED_LOCALES,
  type Locale,
} from "@i18n/config";
import { localizePath } from "@i18n/paths";
import postFilter from "@utils/postFilter";

type BlogEntry = CollectionEntry<"blog">;

/** Locale of a blog entry, from the "es/" or "pt/" prefix of its id. */
export const getEntryLocale = (entry: BlogEntry): Locale => {
  const prefix = entry.id.split("/")[0];
  return (TRANSLATED_LOCALES as readonly string[]).includes(prefix) &&
    entry.id.includes("/")
    ? (prefix as Locale)
    : DEFAULT_LOCALE;
};

/**
 * Slug shared by a post and its translations. A translation records the id of
 * its English source in `translationOf` (Astro slugifies the translation's
 * file name, which loses the case of a custom English slug).
 */
export const getPostSlug = (entry: BlogEntry): string => {
  const locale = getEntryLocale(entry);
  if (locale === DEFAULT_LOCALE) return entry.id;
  return entry.data.translationOf ?? entry.id.slice(locale.length + 1);
};

/** Slugs of the English posts that are published (not draft, not scheduled). */
const publishedEnglishSlugs = async (): Promise<Set<string>> =>
  new Set(
    (
      await getCollection(
        "blog",
        entry => getEntryLocale(entry) === DEFAULT_LOCALE && postFilter(entry)
      )
    ).map(entry => entry.id)
  );

/**
 * Every entry of one locale, unsorted. Translations of an English post that
 * is drafted, scheduled or deleted are left out, even before CI prunes them.
 */
export const getLocalePosts = async (locale: Locale): Promise<BlogEntry[]> => {
  const entries = await getCollection(
    "blog",
    entry => getEntryLocale(entry) === locale
  );
  if (locale === DEFAULT_LOCALE) return entries;
  const published = await publishedEnglishSlugs();
  return entries.filter(entry => published.has(getPostSlug(entry)));
};

/** Publishable versions of a post, keyed by locale. */
export const getPostTranslations = async (
  slug: string
): Promise<Partial<Record<Locale, BlogEntry>>> => {
  const entries = await getCollection(
    "blog",
    entry => getPostSlug(entry) === slug && postFilter(entry)
  );
  const result: Partial<Record<Locale, BlogEntry>> = {};
  // No English post, no translations to announce.
  if (!entries.some(e => getEntryLocale(e) === DEFAULT_LOCALE)) return result;
  for (const locale of LOCALES) {
    const entry = entries.find(e => getEntryLocale(e) === locale);
    if (entry) result[locale] = entry;
  }
  return result;
};

export const postPath = (locale: Locale, slug: string): string =>
  localizePath(locale, `/posts/${slug}/`);
