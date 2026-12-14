import type { PaginateFunction } from "astro";
import { SITE } from "@config";
import type { Locale } from "@i18n/config";
import getSortedPosts from "@utils/getSortedPosts";
import getUniqueTags from "@utils/getUniqueTags";
import getPostsByTag from "@utils/getPostsByTag";
import postFilter from "@utils/postFilter";
import { slugifyStr } from "@utils/slugify";
import { getLocalePosts, getPostSlug } from "./posts";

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
