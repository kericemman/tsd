import Link from "next/link";
import type { CandidateClassification } from "@/modules/ai/classification";
import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";
import type { ProductionJob } from "@/modules/production/workflow";
import { PrepareStoryButton } from "./prepare-story-button";

function localTime(value: string): string {
  return new Date(value).toLocaleString("en-KE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  });
}

export function LeadReviewCard({
  candidate,
  source,
  classification,
  clusterSize,
  job,
  canPrepare,
}: {
  candidate: CandidateRecord;
  source: SourceRecord | null;
  classification?: CandidateClassification;
  clusterSize?: number;
  job: ProductionJob | null;
  canPrepare: boolean;
}) {
  const available = !["ignored", "rejected", "merged"].includes(candidate.status);
  const gaps = classification?.missingEvidence.length
    ? classification.missingEvidence
    : ["Evidence pack not created", "Independent corroboration not checked"];
  const novelty =
    clusterSize === undefined
      ? "Event grouping pending"
      : clusterSize === 1
        ? "First lead in this event group"
        : `${clusterSize} leads grouped around this event`;

  return (
    <section className="lead-review-card" aria-labelledby="lead-review-title">
      <div className="lead-review-header">
        <div>
          <p className="eyebrow">EDITORIAL LEAD REVIEW</p>
          <h2 id="lead-review-title">Prepare this event?</h2>
          <p>Selection records an editor decision and opens an evidence-stage job.</p>
        </div>
        <span className="lead-review-state">{job ? "Selected" : "Unselected"}</span>
      </div>
      <div className="lead-review-facts">
        <div>
          <span>Source authority</span>
          <strong>{candidate.sourceAuthority.replaceAll("_", " ")}</strong>
          <small>{candidate.sourceName}</small>
        </div>
        <div>
          <span>Event time</span>
          <strong>
            {candidate.publishedAt ? localTime(candidate.publishedAt) : "Not supplied"}
          </strong>
          <small>Detected {localTime(candidate.detectedAt)}</small>
        </div>
        <div>
          <span>Region and relevance</span>
          <strong>{candidate.region}</strong>
          <small>
            {classification
              ? `AI triage: ${classification.geography} · unverified`
              : "Kenya/Africa impact not assessed"}
          </small>
        </div>
        <div>
          <span>Novelty signal</span>
          <strong>{novelty}</strong>
          <small>Grouping does not verify the event</small>
        </div>
      </div>
      <div className="lead-review-bottom">
        <div>
          <h3>Evidence gaps</h3>
          <ul>
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
          {classification && <p className="newsroom-note">AI triage: {classification.rationale}</p>}
        </div>
        <div className="lead-review-decision">
          {job ? (
            <Link className="newsroom-button" href={`/newsroom/production/${job.id}`}>
              Open production job
            </Link>
          ) : !available ? (
            <p className="newsroom-note">This lead cannot be prepared in its current status.</p>
          ) : source?.status !== "active" ? (
            <p className="newsroom-note">The source must be active before selection.</p>
          ) : canPrepare ? (
            <PrepareStoryButton candidateId={candidate.id} clusterId={candidate.clusterId} />
          ) : (
            <p className="newsroom-note">An editor or the owner selects leads for production.</p>
          )}
          <small>Selection does not write or publish a story.</small>
        </div>
      </div>
    </section>
  );
}
