import Link from "next/link";
import { redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { listCandidates, listSources, type CandidateRecord } from "@/modules/collector/store";
import { CandidateControls, ManualCandidateForm } from "@/components/collector-controls";
import { latestCandidateClassifications } from "@/modules/ai/classification";
import { listProductionJobsForLeads } from "@/modules/production/store";
import { candidatePriority } from "@/modules/collector/prioritization";
import { listCandidateAutomationDecisions } from "@/modules/automation/handoff";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Incoming", robots: { index: false, follow: false } };
const statuses: CandidateRecord["status"][] = [
  "new",
  "triaged",
  "researching",
  "ignored",
  "rejected",
  "merged",
];
const labels: Record<CandidateRecord["status"], string> = {
  new: "New",
  triaged: "Reviewed",
  researching: "In research",
  ignored: "Ignored",
  rejected: "Rejected",
  merged: "Grouped",
};

export default async function IncomingPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (!["super_admin", "editor", "researcher"].includes(actor.role)) redirect("/newsroom");
  const requested = (await searchParams).status;
  const status = statuses.includes(requested as CandidateRecord["status"])
    ? (requested as CandidateRecord["status"])
    : "new";
  const [candidates, sources] = await Promise.all([listCandidates(status), listSources()]);
  const [classifications, jobs, automationDecisions] = await Promise.all([
    latestCandidateClassifications(candidates.map((item) => item.id)),
    listProductionJobsForLeads(candidates),
    listCandidateAutomationDecisions(candidates.map((item) => item.id)),
  ]);
  const prioritizedCandidates = [...candidates].sort((left, right) => {
    const priorityDifference = candidatePriority(right).score - candidatePriority(left).score;
    return priorityDifference || right.detectedAt.localeCompare(left.detectedAt);
  });
  const manualSources = sources.filter(
    (source) => source.status === "active" && source.type === "manual",
  );
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        label="SOURCES & LEADS"
        title="Incoming leads"
        description="Review new source tips and choose which ones deserve a story. These are leads, not verified facts."
        actions={<Link href="/newsroom/production">Story production →</Link>}
      />
      <nav className="newsroom-queues" aria-label="Filter leads by status">
        {statuses.map((item) => (
          <Link
            key={item}
            href={`/newsroom/incoming?status=${item}`}
            aria-current={status === item ? "page" : undefined}
          >
            {labels[item]}
          </Link>
        ))}
      </nav>
      <div className="desk-section-head">
        <div>
          <h2>{labels[status]} leads</h2>
          <p>Open a lead to inspect sources and decide the next step.</p>
        </div>
      </div>
      {candidates.length ? (
        <div className="desk-list">
          {prioritizedCandidates.map((candidate) => {
            const classification = classifications.get(candidate.id);
            const priority = candidatePriority(candidate);
            const automationDecision = automationDecisions.get(candidate.id);
            const job = jobs.find(
              (item) =>
                item.selectedCandidateId === candidate.id ||
                (candidate.clusterId && item.subjectKey === `cluster:${candidate.clusterId}`),
            );
            return (
              <article className="desk-item" key={candidate.id}>
                <div className="desk-item-head">
                  <h2>
                    <Link href={`/newsroom/incoming/${candidate.id}`}>{candidate.title}</Link>
                  </h2>
                  <span className="desk-status" data-state={candidate.status}>
                    {labels[candidate.status]}
                  </span>
                </div>
                <p>{candidate.summary || "No summary supplied by the source."}</p>
                <div className="desk-meta">
                  <span>{candidate.sourceName}</span>
                  <span>{candidate.region}</span>
                  <span>
                    Found{" "}
                    {new Date(candidate.detectedAt).toLocaleDateString("en-KE", {
                      timeZone: "Africa/Nairobi",
                      dateStyle: "medium",
                    })}
                  </span>
                </div>
                <p className="candidate-priority" aria-label="Advisory triage priority">
                  <strong>{priority.label} triage priority</strong>
                  <span>{priority.score}/100</span>
                  <span>
                    Prioritizes relevance, source authority and recency; does not verify facts.
                  </span>
                </p>
                <div className="desk-item-actions">
                  <Link href={`/newsroom/incoming/${candidate.id}`}>Review lead →</Link>
                  {job && <Link href={`/newsroom/production/${job.id}`}>Continue story →</Link>}
                  {job && (
                    <span>
                      {job.selectionMode === "automatic" ? "Auto-selected" : "Manually selected"}
                    </span>
                  )}
                  <a href={candidate.canonicalUrl} target="_blank" rel="noopener noreferrer">
                    Original source ↗
                  </a>
                </div>
                {(classification || ["super_admin", "editor"].includes(actor.role)) && (
                  <details className="desk-disclosure">
                    <summary>More details and actions</summary>
                    {classification && (
                      <div className="candidate-ai-note">
                        <strong>AI suggestion · needs checking</strong>
                        <p>{classification.rationale}</p>
                        {classification.missingEvidence.length > 0 && (
                          <p>Still needed: {classification.missingEvidence.join("; ")}</p>
                        )}
                      </div>
                    )}
                    {automationDecision && (
                      <div className="candidate-ai-note">
                        <strong>
                          Automation decision · {automationDecision.state.replaceAll("_", " ")}
                        </strong>
                        <p>{automationDecision.decision.reasons.join(" ")}</p>
                        {automationDecision.productionJobId && (
                          <Link href={`/newsroom/production/${automationDecision.productionJobId}`}>
                            Open associated production record →
                          </Link>
                        )}
                        {automationDecision.errorCode && (
                          <p>Handoff issue: {automationDecision.errorCode}</p>
                        )}
                      </div>
                    )}
                    <CandidateControls
                      candidate={candidate}
                      canReject={["super_admin", "editor"].includes(actor.role)}
                    />
                  </details>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <DeskEmpty
          title={`No ${labels[status].toLowerCase()} leads`}
          detail="New items will appear here when approved sources are collected or a lead is added manually."
        />
      )}
      {manualSources.length > 0 && (
        <details className="desk-form-disclosure">
          <summary>Add a lead manually</summary>
          <ManualCandidateForm sources={manualSources} />
        </details>
      )}
    </main>
  );
}
