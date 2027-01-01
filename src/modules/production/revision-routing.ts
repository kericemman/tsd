import { z } from "zod";
import type { ProductionJob, ProductionStage } from "./workflow";

export const revisionCategories = [
  "clarity",
  "headline",
  "research",
  "context",
  "regional",
  "unsupported_claim",
  "citation",
  "structure",
  "cover",
  "inline_media",
  "video",
] as const;
export const revisionCategorySchema = z.enum(revisionCategories);
export type RevisionCategory = z.infer<typeof revisionCategorySchema>;

export function classifyRevisionFeedback(note: string): RevisionCategory[] {
  const patterns: [RevisionCategory, RegExp][] = [
    ["clarity", /clarif|clear|simplif|language|readab/i],
    ["headline", /headline|title/i],
    ["research", /research|evidence/i],
    ["context", /context|background/i],
    ["regional", /keny|africa|regional/i],
    ["unsupported_claim", /unsupported|unsubstantiated|false claim/i],
    ["citation", /citat|reference|source link/i],
    ["structure", /structure|reorganis|reorganiz/i],
    ["cover", /cover|hero/i],
    ["inline_media", /inline|image|photo/i],
    ["video", /video|youtube/i],
  ];
  return patterns.filter(([, pattern]) => pattern.test(note)).map(([category]) => category);
}

const routes: Record<RevisionCategory, ProductionStage> = {
  clarity: "draft",
  headline: "draft",
  structure: "draft",
  research: "research",
  context: "research",
  regional: "research",
  unsupported_claim: "evidence",
  citation: "citation",
  cover: "media_discovery",
  inline_media: "media_discovery",
  video: "media_discovery",
};

export function routeRevision(categories: RevisionCategory[]): ProductionStage | null {
  const order: ProductionStage[] = [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "citation",
  ];
  return order.find((stage) => categories.some((category) => routes[category] === stage)) ?? null;
}

export function revisionPlan(job: ProductionJob, categories: RevisionCategory[]) {
  const stage = routeRevision(categories);
  const order: ProductionStage[] = [
    "evidence",
    "research",
    "media_discovery",
    "visual_creation",
    "draft",
    "citation",
    "editorial_review",
    "ready_for_owner",
  ];
  return {
    stage,
    retained: stage
      ? job.outputs.filter((output) => {
          // Media changes require a new citation/editor review, but do not
          // themselves change the factual article text.
          const mediaOnly = categories.every((category) =>
            ["cover", "inline_media", "video"].includes(category),
          );
          const researchRevision = ["research", "context", "regional"].some((category) =>
            categories.includes(category as RevisionCategory),
          );
          return (
            order.indexOf(output.stage) < order.indexOf(stage) ||
            (mediaOnly && output.stage === "draft") ||
            (researchRevision &&
              !categories.some((category) =>
                ["cover", "inline_media", "video"].includes(category),
              ) &&
              ["media_discovery", "visual_creation"].includes(output.stage))
          );
        })
      : job.outputs.filter((output) => output.stage !== "editorial_review"),
  };
}
