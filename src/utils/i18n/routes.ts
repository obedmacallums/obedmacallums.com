import type { PaginateFunction } from "astro";
import type { CollectionEntry } from "astro:content";
import { SITE } from "@config";
import { LOCALES, type Locale } from "@i18n/config";
import { localizePath, type Alternate } from "@i18n/paths";
import getSortedPosts from "@utils/getSortedPosts";
import getUniqueTags from "@utils/getUniqueTags";
import getPostsByTag from "@utils/getPostsByTag";
import postFilter from "@utils/postFilter";
import { slugifyStr } from "@utils/slugify";
import { getLocalePosts, getPostSlug } from "./posts";

type BlogEntry = CollectionEntry<"blog">;

/** Posts listed on /posts/ in a locale (as postsIndexPaths paginates them). */
export const listedPosts = async (locale: Locale): Promise<BlogEntry[]> =>
  getSortedPosts(
    (await getLocalePosts(locale)).filter(({ data }) => !data.draft)
  );

/** Posts listed on /tags/<tag>/ in a locale (as tagPaths paginates them). */
export const taggedPosts =
  (tag: string) =>
  async (locale: Locale): Promise<BlogEntry[]> =>
    getPostsByTag(await getLocalePosts(locale), tag);

/**
 * Page `pageNumber` of a paginated listing at `basePath`, in every locale
 * where that page exists. `firstPageAlways`: page 1 exists even when empty.
 */
export const listingAlternates = async (
  basePath: string,
  pageNumber: number,
  postsOf: (locale: Locale) => Promise<BlogEntry[]>,
  firstPageAlways = false
): Promise<Alternate[]> => {
  const alternates: Alternate[] = [];
  for (const locale of LOCALES) {
    const count = (await postsOf(locale)).length;
    const pages =
      Math.ceil(count / SITE.postPerPage) || (firstPageAlways ? 1 : 0);
    if (pageNumber > pages) continue;
    const path = pageNumber === 1 ? basePath : `${basePath}${pageNumber}/`;
    alternates.push({ locale, href: localizePath(locale, path) });
  }
  return alternates;
};

// Shared getStaticPaths bodies for the English routes and src/pages/[lang]/.
// `params` carries extra route params (e.g. { lang: "es" }).
type ExtraParams = Record<string, string>;

export const postsIndexPaths = async (
  locale: Locale,
  paginate: PaginateFunction,
  params: ExtraParams = {}
) => {
  const posts = (await getLocalePosts(locale)).filter(
    ({ data }) => !data.draft
  );
  return paginate(getSortedPosts(posts), {
    pageSize: SITE.postPerPage,
    params,
    props: { locale },
  });
};

export const postDetailPaths = async (
  locale: Locale,
  params: ExtraParams = {}
) => {
  const all = await getLocalePosts(locale);
  const sortedPosts = getSortedPosts(all);
  // Drafts and scheduled posts get no page until they are published.
  return all.filter(postFilter).map(post => ({
    params: { ...params, slug: getPostSlug(post) },
    props: { post, posts: sortedPosts, locale },
  }));
};

export const tagPaths = async (
  locale: Locale,
  paginate: PaginateFunction,
  params: ExtraParams = {}
) => {
  const posts = await getLocalePosts(locale);
  return getUniqueTags(posts).flatMap(({ tag, tagName }) =>
    paginate(getPostsByTag(posts, tag), {
      params: { ...params, tag },
      props: { tagName, locale },
      pageSize: SITE.postPerPage,
    })
  );
};

export const postOgPaths = async (locale: Locale, params: ExtraParams = {}) => {
  const posts = (await getLocalePosts(locale)).filter(
    post => postFilter(post) && !post.data.ogImage
  );
  return posts.map(post => ({
    params: { ...params, slug: slugifyStr(post.data.title) },
    props: post,
  }));
};
