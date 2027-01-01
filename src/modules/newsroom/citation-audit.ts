import { randomUUID } from "node:crypto";
import type { StoryRecord } from "./story";

export type CitationFinding = {
  kind: "uncited_block" | "unsupported_claim" | "contradicted_claim" | "source_unreachable";
  severity: "warning" | "blocking";
  message: string;
  blockIndex?: number;
  claimId?: string;
  sourceId?: string;
};

export type CitationAudit = {
  id: string;
  storyId: string;
  revision: number;
  status: "advisory_unverified";
  createdAt: string;
  actorId: string;
  findings: CitationFinding[];
  blocks: { index: number; text: string; sourceIds: string[] }[];
  proposedClaims: { blockIndex: number; text: string; suggestedSourceIds: string[] }[];
  sources: { id: string; url: string; reachable: boolean | null; detail: string }[];
};

function blockText(block: StoryRecord["document"]["content"][number]): string {
  if (block.type === "image" || block.type === "youtube") return "";
  if (block.type === "paragraph" || block.type === "heading")
    return block.content.map((part) => part.text).join("");
  if (block.type === "blockquote")
    return block.content
      .flatMap((part) => part.content)
      .map((part) => part.text)
      .join(" ");
  return block.content
    .flatMap((item) => item.content)
    .flatMap((part) => part.content)
    .map((part) => part.text)
    .join(" ");
}

export function buildCitationAudit(
  story: StoryRecord,
  actorId: string,
  sourceChecks: { id: string; reachable: boolean | null; detail: string }[],
): CitationAudit {
  const findings: CitationFinding[] = [];
  const sourceIds = new Set(story.sources.map((source) => source.id));
  const blocks = story.document.content.flatMap((block, index) => {
    if (block.type === "heading" || block.type === "image" || block.type === "youtube") return [];
    const text = blockText(block).trim();
    const mapped = [
      ...new Set(
        story.citations.filter((item) => item.blockIndex === index).map((item) => item.sourceId),
      ),
    ];
    const valid = mapped.filter((id) => sourceIds.has(id));
    if (text && !valid.length)
      findings.push({
        kind: "uncited_block",
        severity: "blocking",
        message: `Body block ${index + 1} has no recorded source.`,
        blockIndex: index,
      });
    return [{ index, text: text.slice(0, 500), sourceIds: valid }];
  });
  const proposedClaims = blocks
    .flatMap((block) =>
      block.text
        .split(/(?<=[.!?])\s+/)
        .map((text) => text.trim())
        .filter((text) => text.length >= 25)
        .map((text) => ({
          blockIndex: block.index,
          text,
          suggestedSourceIds: block.sourceIds,
        })),
    )
    .slice(0, 100);
  for (const claim of story.claims.filter((item) => item.important)) {
    const supports = (claim.evidence ?? []).filter(
      (item) => item.relation === "supports" && sourceIds.has(item.sourceId),
    );
    const contradictions = (claim.evidence ?? []).filter(
      (item) => item.relation === "contradicts" && sourceIds.has(item.sourceId),
    );
    if (!supports.length)
      findings.push({
        kind: "unsupported_claim",
        severity: "blocking",
        message: `Important claim needs an inspectable supporting evidence link: ${claim.text}`,
        claimId: claim.id,
      });
    if (contradictions.length)
      findings.push({
        kind: "contradicted_claim",
        severity: "blocking",
        message: `Important claim has contradictory recorded evidence: ${claim.text}`,
        claimId: claim.id,
      });
  }
  const checks = story.sources.map((source) => {
    const check = sourceChecks.find((item) => item.id === source.id);
    const reachable = check?.reachable ?? null;
    const detail = check?.detail ?? "Not checked";
    if (reachable === false)
      findings.push({
        kind: "source_unreachable",
        severity: "warning",
        message: `Source link could not be reached: ${source.title} (${detail}).`,
        sourceId: source.id,
      });
    return { id: source.id, url: source.url, reachable, detail };
  });
  return {
    id: randomUUID(),
    storyId: story.id,
    revision: story.revision,
    status: "advisory_unverified",
    createdAt: new Date().toISOString(),
    actorId,
    findings,
    blocks,
    proposedClaims,
    sources: checks,
  };
}
