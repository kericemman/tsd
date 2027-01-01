import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const id = z.uuid();
const httpsUrl = z.url().refine((value) => new URL(value).protocol === "https:");
const text = (max: number) => z.string().trim().min(1).max(max);

export const mediaCandidateSchema = z.object({
  id,
  imageUrl: httpsUrl,
  originUrl: httpsUrl,
  sourceCandidateId: id,
  title: text(300),
  publisher: text(160),
  discoveryMethod: z.enum(["official_page_metadata", "official_article_image"]),
  discoveredAt: z.iso.datetime({ offset: true }),
  rightsStatus: z.enum(["pending", "approved", "rejected"]),
  credit: z.string().trim().max(300).optional(),
  permissionBasis: z.string().trim().max(500).optional(),
  reviewNote: z.string().trim().max(500).optional(),
  reviewedBy: id.optional(),
  reviewedAt: z.iso.datetime({ offset: true }).optional(),
});
export type MediaCandidate = z.infer<typeof mediaCandidateSchema>;

export const mediaPackSchema = z.object({
  id,
  jobId: id,
  sourceFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  version: z.number().int().positive(),
  candidates: z.array(mediaCandidateSchema).max(30),
  selectedCandidateId: id.optional(),
  decision: z.enum(["selected", "no_suitable_media"]).optional(),
  status: z.enum(["collecting", "ready"]),
  decisionNote: z.string().trim().max(500).optional(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type MediaPack = z.infer<typeof mediaPackSchema>;

export function mediaReadiness(pack: MediaPack): string[] {
  if (pack.decision === "no_suitable_media") {
    if (pack.candidates.some((candidate) => candidate.rightsStatus !== "rejected"))
      return ["Review or reject every candidate before choosing no cover."];
    if (!pack.decisionNote || pack.decisionNote.length < 10)
      return ["Explain why no suitable cover is available."];
    return [];
  }
  if (!pack.candidates.length) return ["No image candidates were discovered."];
  if (!pack.candidates.some((candidate) => candidate.rightsStatus === "approved"))
    return ["At least one image needs documented rights approval."];
  const chosen = pack.candidates.find((candidate) => candidate.id === pack.selectedCandidateId);
  if (!chosen || chosen.rightsStatus !== "approved") return ["Select an approved image."];
  if (!chosen.credit?.trim() || (chosen.permissionBasis?.trim().length ?? 0) < 10)
    return ["Record a credit line and a permission basis of at least 10 characters."];
  return [];
}

export function mediaPackHash(pack: MediaPack): string {
  return createHash("sha256").update(JSON.stringify(pack)).digest("hex");
}

export function imageFromMetadata(html: string, pageUrl: string): string | null {
  const tags = html.match(/<meta\s+[^>]*>/gi) ?? [];
  const tag = tags.find((value) => /\b(?:property|name)\s*=\s*["']og:image["']/i.test(value));
  const raw = tag?.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
  if (!raw) return null;
  try {
    const url = new URL(raw.replaceAll("&amp;", "&"), pageUrl);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Discover article-context images only. Rights still require review. */
export function articleImageCandidates(html: string, pageUrl: string): string[] {
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  if (!article) return [];
  const urls = new Set<string>();
  for (const tag of article.match(/<img\b[^>]*>/gi) ?? []) {
    const raw = tag.match(/\s(?:data-src|src)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!raw) continue;
    try {
      const url = new URL(raw.replaceAll("&amp;", "&"), pageUrl);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        /(?:logo|icon|avatar|pixel|badge|sprite)/i.test(url.pathname) ||
        /\.(?:svg|gif)(?:$|\?)/i.test(url.pathname)
      )
        continue;
      urls.add(url.toString());
    } catch {
      /* Ignore invalid source markup. */
    }
  }
  return [...urls].slice(0, 5);
}

export function newMediaPack(jobId: string, sourceFingerprint: string): MediaPack {
  return mediaPackSchema.parse({
    id: randomUUID(),
    jobId,
    sourceFingerprint,
    version: 1,
    candidates: [],
    status: "collecting",
    updatedAt: new Date().toISOString(),
  });
}
