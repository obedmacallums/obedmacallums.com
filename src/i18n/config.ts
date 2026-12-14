import localesConfig from "./locales.json";

export type Locale = "en" | "es" | "pt";

export interface LocaleMeta {
  label: string;
  short: string;
  langTag: string;
  hreflang: string;
  dateLocale: string;
  ogLocale: string;
  tocHeading: string;
  /** Label of the collapsed table of contents; {heading} is the heading text. */
  tocSummary: string;
  promptName: string;
}

export const DEFAULT_LOCALE = localesConfig.defaultLocale as Locale;

export const LOCALE_META = localesConfig.locales as Record<Locale, LocaleMeta>;

export const LOCALES = Object.keys(LOCALE_META) as readonly Locale[];

export const TRANSLATED_LOCALES: readonly Locale[] = LOCALES.filter(
  locale => locale !== DEFAULT_LOCALE
);

export const isLocale = (value: string): value is Locale =>
  (LOCALES as readonly string[]).includes(value);
