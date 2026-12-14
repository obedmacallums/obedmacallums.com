import type { APIRoute } from "astro";
import type { CollectionEntry } from "astro:content";
import { generateOgImageForPost } from "@utils/generateOgImages";
import { postOgPaths } from "@utils/i18n/routes";

export async function getStaticPaths() {
  return postOgPaths("en");
}

export const GET: APIRoute = async ({ props }) =>
  new Response(await generateOgImageForPost(props as CollectionEntry<"blog">), {
    headers: { "Content-Type": "image/png" },
  });
