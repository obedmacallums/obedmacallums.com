import rss from "@astrojs/rss";
import { SITE } from "@config";
import type { Locale } from "@i18n/config";
import { localizePath } from "@i18n/paths";
import { useTranslations } from "@i18n/ui";
import getSortedPosts from "@utils/getSortedPosts";
import { getLocalePosts, getPostSlug, postPath } from "./posts";

export const rssResponse = async (locale: Locale): Promise<Response> => {
  const t = useTranslations(locale);
  const sortedPosts = getSortedPosts(await getLocalePosts(locale));
  return rss({
    title: t("site.title"),
    description: t("site.desc"),
    // The channel links to the locale's home; item links are absolute paths.
    site: new URL(localizePath(locale, "/"), SITE.website).href,
    items: sortedPosts.map(post => ({
      link: postPath(locale, getPostSlug(post)),
      title: post.data.title,
      description: post.data.description,
      pubDate: new Date(post.data.modDatetime ?? post.data.pubDatetime),
    })),
  });
};
