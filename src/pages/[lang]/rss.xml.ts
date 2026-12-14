import type { APIRoute } from "astro";
import type { Locale } from "@i18n/config";
import { langPaths } from "@utils/i18n/langPaths";
import { rssResponse } from "@utils/i18n/rss";

export const getStaticPaths = langPaths;

export const GET: APIRoute = ({ props }) =>
  rssResponse((props as { locale: Locale }).locale);
