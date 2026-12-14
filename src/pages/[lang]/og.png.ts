import type { APIRoute } from "astro";
import type { Locale } from "@i18n/config";
import { generateOgImageForSite } from "@utils/generateOgImages";
import { langPaths } from "@utils/i18n/langPaths";

export const getStaticPaths = langPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(
    await generateOgImageForSite((props as { locale: Locale }).locale),
    { headers: { "Content-Type": "image/png" } }
  );
