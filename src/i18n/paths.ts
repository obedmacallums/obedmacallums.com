import {
  DEFAULT_LOCALE,
  LOCALES,
  TRANSLATED_LOCALES,
  type Locale,
} from "./config";

export type Alternate = { locale: Locale; href: string };

/** Prefix an unlocalized path ("/posts/x/") with the locale ("/es/posts/x/"). */
export const localizePath = (locale: Locale, path: string): string => {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return normalized;
  return `/${locale}${normalized}`;
};

/** Locale of a pathname, by its first segment. */
export const getLocaleFromPath = (pathname: string): Locale => {
  const first = pathname.split("/")[1] ?? "";
  return (TRANSLATED_LOCALES as readonly string[]).includes(first)
    ? (first as Locale)
    : DEFAULT_LOCALE;
};

/** Pathname without its locale prefix ("/es/posts/x/" → "/posts/x/"). */
export const stripLocale = (pathname: string): string => {
  const locale = getLocaleFromPath(pathname);
  if (locale === DEFAULT_LOCALE) return pathname;
  const rest = pathname.slice(locale.length + 1);
  return rest === "" ? "/" : rest;
};

/** Equivalent paths of an unlocalized path in the given locales. */
export const alternatesFor = (
  path: string,
  locales: readonly Locale[] = LOCALES
): Alternate[] =>
  locales.map(locale => ({ locale, href: localizePath(locale, path) }));
