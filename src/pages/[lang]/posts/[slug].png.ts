import type { APIRoute } from "astro";
import type { CollectionEntry } from "astro:content";
import { TRANSLATED_LOCALES } from "@i18n/config";
import { generateOgImageForPost } from "@utils/generateOgImages";
import { postOgPaths } from "@utils/i18n/routes";

export async function getStaticPaths() {
  return (
    await Promise.all(
      TRANSLATED_LOCALES.map(lang => postOgPaths(lang, { lang }))
    )
  ).flat();
}

export const GET: APIRoute = async ({ props }) =>
  new Response(await generateOgImageForPost(props as CollectionEntry<"blog">), {
    headers: { "Content-Type": "image/png" },
  });
