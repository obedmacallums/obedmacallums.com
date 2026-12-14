import { TRANSLATED_LOCALES } from "@i18n/config";

/** getStaticPaths entries for the src/pages/[lang]/ routes that take no other params. */
export const langPaths = () =>
  TRANSLATED_LOCALES.map(lang => ({
    params: { lang },
    props: { locale: lang },
  }));
