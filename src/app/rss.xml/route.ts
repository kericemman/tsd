import { publicationRepository } from "@/modules/publication/repository";
import { renderRss, rssHeaders } from "@/lib/rss";
import { brand } from "@/modules/domain/brand";

export const dynamic = "force-dynamic";

export async function GET() {
  const stories =
    process.env.PUBLICATION_LIVE === "true"
      ? await publicationRepository.listStories({ limit: 30 })
      : [];
  return new Response(renderRss(brand.name, brand.description, stories), { headers: rssHeaders });
}
