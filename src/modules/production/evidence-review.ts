import type { EvidenceClaim, EvidencePack } from "./evidence";

export function claimAssessment(claim: EvidenceClaim): "researched" | "missing" | "contradicted" {
  if (claim.evidence.some((link) => link.relation === "contradicts")) return "contradicted";
  if (claim.evidence.some((link) => link.relation === "supports")) return "researched";
  return "missing";
}

export function evidenceReadiness(
  pack: Pick<EvidencePack, "documents" | "claims" | "timeline" | "relationships">,
): string[] {
  const issues: string[] = [];
  if (!pack.documents.length) issues.push("Add at least one source extract.");
  const reviewed = new Set(
    pack.documents
      .filter((document) => document.kind === "document_extract")
      .map((document) => document.id),
  );
  if (!reviewed.size)
    issues.push("Add a reviewed document extract; feed summaries are leads only.");
  if (!pack.timeline.length) issues.push("Add a source-backed event timeline entry.");
  if (pack.documents.length > 1) {
    const reached = new Set([pack.documents[0].id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const relation of pack.relationships) {
        if (reached.has(relation.firstDocumentId) && !reached.has(relation.secondDocumentId)) {
          reached.add(relation.secondDocumentId);
          changed = true;
        }
        if (reached.has(relation.secondDocumentId) && !reached.has(relation.firstDocumentId)) {
          reached.add(relation.firstDocumentId);
          changed = true;
        }
      }
    }
    if (reached.size !== pack.documents.length)
      issues.push("Record how every source relates to another source.");
  }
  const important = pack.claims.filter((claim) => claim.important);
  if (!important.length) issues.push("Add at least one important factual claim.");
  for (const claim of important)
    if (claimAssessment(claim) !== "researched")
      issues.push(`Resolve important claim: ${claim.text.slice(0, 100)}`);
  if (
    important.length &&
    !important.some((claim) =>
      claim.evidence.some((link) => link.relation === "supports" && reviewed.has(link.documentId)),
    )
  )
    issues.push("Link an important claim to a reviewed document extract.");
  return issues;
}
