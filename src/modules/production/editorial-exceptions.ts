import { createHash } from "node:crypto";
import type { CitationAudit } from "@/modules/newsroom/citation-audit";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import type { StoryRecord } from "@/modules/newsroom/story";
import { mediaReadiness, type MediaPack } from "./media";
import { visualReadiness, type VisualPack } from "./visual";
import type { DraftPack } from "./draft-contract";
import type { ProductionJob } from "./workflow";

export type ExceptionGroup =
  | "Evidence and contradictions"
  | "Source independence"
  | "Media rights"
  | "Story quality"
  | "Originality and legal review";

export type EditorialException = {
  id: string;
  group: ExceptionGroup;
  message: string;
  blocking: boolean;
};

export function editorialExceptions(input: {
  job: ProductionJob;
  story: StoryRecord | null;
  audit: CitationAudit | null;
  media: MediaPack | null;
  visual: VisualPack | null;
  draft: DraftPack | null;
}): EditorialException[] {
  const { job, story, audit, media, visual, draft } = input;
  const items: EditorialException[] = [];
  const add = (group: ExceptionGroup, message: string, blocking = true) => {
    const id = createHash("sha256").update(`${group}\n${message}`).digest("hex").slice(0, 20);
    items.push({ id, group, message, blocking });
  };
  if (!story || !job.storyBinding) {
    add("Story quality", "Open or create the story draft before editor review.");
    return items;
  }
  if (story.revision !== job.storyBinding.revision)
    add(
      "Story quality",
      "The story changed. Reconnect its latest revision to this production job.",
    );
  if (story.status !== "ready_for_review")
    add("Story quality", "Finish the story checks and mark it ready for review in the editor.");
  for (const issue of checkStoryQuality(story)) {
    const group: ExceptionGroup =
      issue.code === "contradicted_claim" ||
      issue.code === "unsupported_claim" ||
      issue.code === "broken_claim_evidence" ||
      issue.code === "broken_citation" ||
      issue.code === "uncited_paragraph"
        ? "Evidence and contradictions"
        : issue.code === "insufficient_corroboration" || issue.code === "weak_source"
          ? "Source independence"
          : issue.code.startsWith("media_") || issue.code === "generated_media_label"
            ? "Media rights"
            : "Story quality";
    add(group, issue.message, issue.blocking);
  }
  if (!audit || audit.revision !== story.revision)
    add("Evidence and contradictions", "Run a citation audit for the current story revision.");
  else
    for (const finding of audit.findings)
      add("Evidence and contradictions", finding.message, finding.severity === "blocking");
  if (!media) add("Media rights", "Complete the cover decision and rights review.");
  else for (const message of mediaReadiness(media)) add("Media rights", message);
  if (!visual) add("Media rights", "Record whether the story needs a conceptual illustration.");
  else for (const message of visualReadiness(visual)) add("Media rights", message);
  for (const warning of draft?.warnings ?? []) add("Originality and legal review", warning, false);
  return items;
}
