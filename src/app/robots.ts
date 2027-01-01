import type { MetadataRoute } from "next";
import { publicSiteUrl } from "@/lib/public-urls";

export default function robots(): MetadataRoute.Robots {
  const live = process.env.PUBLICATION_LIVE === "true";
  return {
    rules: {
      userAgent: "*",
      ...(live
        ? {
            allow: "/",
            disallow: [
              "/api/",
              "/newsroom",
              "/design-preview/",
              "/account",
              "/login",
              "/register",
              "/search",
            ],
          }
        : { disallow: "/" }),
    },
    sitemap: live
      ? [`${publicSiteUrl()}/sitemap.xml`, `${publicSiteUrl()}/news-sitemap.xml`]
      : undefined,
  };
}
