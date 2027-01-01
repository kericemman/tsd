import type { MetadataRoute } from "next";
import { brand } from "@/modules/domain/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: brand.name,
    short_name: brand.shortName,
    description: brand.description,
    start_url: "/",
    display: "standalone",
    background_color: brand.colors.paper,
    theme_color: brand.colors.ink,
    icons: [
      { src: brand.assets.faviconIco, sizes: "any", type: "image/x-icon" },
      { src: brand.assets.favicon, sizes: "any", type: "image/svg+xml" },
    ],
  };
}
