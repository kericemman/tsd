import type { StoryRecord } from "./story";

export type QualityIssue = { code: string; message: string; blocking: boolean };

export function checkStoryQuality(story: StoryRecord): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (
    !story.document.content.some(
      (node) => node.type === "paragraph" && node.content?.some((part) => part.text.trim()),
    )
  )
    issues.push({
      code: "empty_body",
      message: "Add at least one substantive paragraph.",
      blocking: true,
    });
  if (!story.sources.length)
    issues.push({ code: "no_sources", message: "Attach at least one source.", blocking: true });
  const sourceIds = new Set(story.sources.map((source) => source.id));
  for (const source of story.sources) {
    if (source.accessState !== "accessible")
      issues.push({
        code: "source_unavailable",
        message: `Source “${source.title}” is not marked accessible.`,
        blocking: true,
      });
    if (source.authority === "discovery" || source.authority === "user_submitted")
      issues.push({
        code: "weak_source",
        message: `Source “${source.title}” needs corroboration.`,
        blocking: true,
      });
  }
  for (const citation of story.citations) {
    if (
      !sourceIds.has(citation.sourceId) ||
      citation.blockIndex >= story.document.content.length ||
      story.document.content[citation.blockIndex]?.type === "heading" ||
      story.document.content[citation.blockIndex]?.type === "image"
    )
      issues.push({
        code: "broken_citation",
        message: "A citation points to a missing source, heading or section.",
        blocking: true,
      });
  }
  if (
    new Set(story.citations.map((citation) => `${citation.blockIndex}:${citation.sourceId}`))
      .size !== story.citations.length
  )
    issues.push({
      code: "duplicate_citation",
      message: "Remove duplicate section citations.",
      blocking: true,
    });
  for (const [index, node] of story.document.content.entries()) {
    if (
      node.type !== "heading" &&
      node.type !== "image" &&
      node.type !== "youtube" &&
      !story.citations.some((citation) => citation.blockIndex === index)
    )
      issues.push({
        code: "uncited_paragraph",
        message: `Part ${index + 1} of the text needs a source.`,
        blocking: true,
      });
  }
  for (const claim of story.claims) {
    if (!claim.important) continue;
    const supports = new Set([
      ...(claim.sourceIds ?? []),
      ...(claim.evidence ?? [])
        .filter((item) => item.relation === "supports")
        .map((item) => item.sourceId),
    ]);
    const validSources = story.sources.filter(
      (source) => supports.has(source.id) && source.accessState === "accessible",
    );
    const contradictions = (claim.evidence ?? []).filter(
      (item) => item.relation === "contradicts" && sourceIds.has(item.sourceId),
    );
    if ((claim.evidence ?? []).some((item) => !sourceIds.has(item.sourceId)))
      issues.push({
        code: "broken_claim_evidence",
        message: `Important claim “${claim.text}” references a removed source.`,
        blocking: true,
      });
    if (claim.status !== "verified" || !validSources.length)
      issues.push({
        code: "unsupported_claim",
        message: `Important claim “${claim.text}” is not verified with an accessible recorded source.`,
        blocking: true,
      });
    if (contradictions.length)
      issues.push({
        code: "contradicted_claim",
        message: `Important claim “${claim.text}” has contradictory evidence requiring resolution.`,
        blocking: true,
      });
    if (
      story.riskLevel === "high" &&
      (new Set(validSources.map((source) => source.publisher.trim().toLowerCase())).size < 2 ||
        new Set(validSources.map((source) => new URL(source.url).hostname.replace(/^www\./, "")))
          .size < 2)
    )
      issues.push({
        code: "insufficient_corroboration",
        message: `High-risk claim “${claim.text}” needs two independent source publishers.`,
        blocking: true,
      });
    if (claim.status === "verified" && story.riskLevel === "high" && claim.confidence === undefined)
      issues.push({
        code: "missing_confidence",
        message: `High-risk claim “${claim.text}” needs a recorded confidence score.`,
        blocking: true,
      });
    if (
      claim.status === "verified" &&
      claim.confidence !== undefined &&
      claim.confidence < (story.riskLevel === "high" ? 0.85 : 0.7)
    )
      issues.push({
        code: "low_confidence",
        message: `Important claim “${claim.text}” has insufficient verification confidence.`,
        blocking: true,
      });
  }
  if (!story.hero)
    issues.push({
      code: "media_cover_required",
      message: "This story has no cover picture. It can be published without one.",
      blocking: false,
    });
  if (story.hero && story.hero.rightsStatus !== "approved")
    issues.push({
      code: "media_rights",
      message: "Hero image rights require approval.",
      blocking: true,
    });
  if (
    story.hero &&
    (!story.hero.originUrl ||
      !story.hero.creator ||
      !story.hero.licence ||
      !story.hero.verificationNote)
  )
    issues.push({
      code: "media_provenance",
      message:
        "Hero image needs its origin, creator, licence and verification note before publication.",
      blocking: true,
    });
  if (story.hero?.generated && !/illustration|concept|generated/i.test(story.hero.caption))
    issues.push({
      code: "generated_media_label",
      message:
        "Generated hero art must be visibly labelled as an illustration or conceptual image.",
      blocking: true,
    });
  if (!story.authorName.trim())
    issues.push({ code: "author", message: "Add a real public byline.", blocking: true });
  return issues;
}
