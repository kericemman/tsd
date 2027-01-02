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
    : ["Collect the sources", "Check that a second source agrees"];
  const novelty =
    clusterSize === undefined
      ? "Not compared yet"
      : clusterSize === 1
        ? "Only this one so far"
        : `${clusterSize} topics about the same news`;

  return (
    <section className="lead-review-card" aria-labelledby="lead-review-title">
      <div className="lead-review-header">
        <div>
          <h2 id="lead-review-title">Make this a story?</h2>
          <p>
            We open a page where you collect the sources first. Nothing is written or published yet.
          </p>
        </div>
        <span className="lead-review-state">{job ? "Story started" : "Not started"}</span>
      </div>
      <div className="lead-review-facts">
        <div>
          <span>Source</span>
          <strong>{candidate.sourceAuthority.replaceAll("_", " ")}</strong>
          <small>{candidate.sourceName}</small>
        </div>
        <div>
          <span>Published</span>
          <strong>{candidate.publishedAt ? localTime(candidate.publishedAt) : "Not known"}</strong>
          <small>Found {localTime(candidate.detectedAt)}</small>
        </div>
        <div>
          <span>Place</span>
          <strong>{candidate.region}</strong>
          <small>
            {classification
              ? `AI thinks: ${classification.geography}`
              : "Meaning for Kenya not checked yet"}
          </small>
        </div>
        <div>
          <span>Other reports</span>
          <strong>{novelty}</strong>
        </div>
      </div>
      <div className="lead-review-bottom">
        <div>
          <h3>Still to do</h3>
          <ul>
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
          {classification && <p className="newsroom-note">AI note: {classification.rationale}</p>}
        </div>
        <div className="lead-review-decision">
          {job ? (
            <Link className="newsroom-button" href={`/newsroom/production/${job.id}`}>
              Continue this story
            </Link>
          ) : !available ? (
            <p className="newsroom-note">This topic was ignored, rejected or merged.</p>
          ) : source?.status !== "active" ? (
            <p className="newsroom-note">Switch on its news source first.</p>
          ) : canPrepare ? (
            <PrepareStoryButton candidateId={candidate.id} clusterId={candidate.clusterId} />
          ) : (
            <p className="newsroom-note">Only an editor or the owner can start a story.</p>
          )}
        </div>
      </div>
    </section>
  );
}
