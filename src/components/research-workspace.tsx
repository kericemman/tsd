"use client";

import { useState } from "react";
import type { ProductionJob } from "@/modules/production/workflow";
import type { ProductionResearch } from "@/modules/production/research-contract";
import type { EvidencePack } from "@/modules/production/evidence";

export function ResearchWorkspace({
  job,
  research,
  evidence,
  coverage,
  providerResponded,
}: {
  job: ProductionJob;
  research: ProductionResearch | null;
  evidence: EvidencePack | null;
  coverage: { id: string; headline: string; slug: string }[];
  providerResponded: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const documents = new Map(evidence?.documents.map((document) => [document.id, document]) ?? []);
  const stalled =
    job.stage === "research" &&
    job.state === "running" &&
    Date.now() - Date.parse(job.updatedAt) > 120_000;
  const events = new Map(evidence?.timeline.map((event) => [event.id, event]) ?? []);
  const coverageById = new Map(coverage.map((story) => [story.id, story]));
  async function run() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${job.id}/research`, {
        method: "POST",
      });
      if (!response.ok) {
        const result = (await response.json()) as { code?: string };
        throw new Error(result.code ?? "Research could not be queued");
      }
      setMessage("Research queued. Refresh this page to see the result or failure.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Research could not be queued");
    } finally {
      setBusy(false);
    }
  }
  function citations(documentIds: string[]) {
    return (
      <span className="research-citations">
        {documentIds.map((id) => {
          const document = documents.get(id);
          return (
            document && (
              <a key={id} href={document.url} target="_blank" rel="noopener noreferrer">
                {document.publisher} ↗
              </a>
            )
          );
        })}
      </span>
    );
  }
  return (
    <section
      className="newsroom-panel research-workspace"
      aria-labelledby="research-workspace-title"
    >
      <p className="eyebrow">RESEARCH AGENT</p>
      <h2 id="research-workspace-title">Source-bound research brief</h2>
      <p className="newsroom-note">
        The agent works from the completed evidence pack. Its output is advisory until an editor
        checks each claim and source.
      </p>
      {job.stage === "research" && job.state === "failed" && providerResponded && (
        <p role="status">
          A provider response was recorded for the latest attempt. The output failed validation, so
          this workspace will not offer a retry for that attempt.
        </p>
      )}
      {job.stage === "research" &&
        !providerResponded &&
        (["queued", "failed"].includes(job.state) || stalled) && (
          <button type="button" disabled={busy} onClick={() => void run()}>
            {busy
              ? "Queueing…"
              : stalled
                ? "Retry stalled research"
                : job.state === "failed"
                  ? "Retry research"
                  : "Run research agent"}
          </button>
        )}
      {job.stage === "research" && job.state === "running" && !stalled && (
        <p>Research is running. Refresh for the result.</p>
      )}
      {message && <p role="status">{message}</p>}
      {research && (
        <div className="research-brief">
          <p className="newsroom-note">
            Advisory · {research.model} · {research.promptVersion} ·{" "}
            {new Date(research.createdAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
          </p>
          <h3>Event</h3>
          <p>
            {research.event.text} {citations(research.event.documentIds)}
          </p>
          <h3>Timeline</h3>
          <ul>
            {research.timeline.map((item) => (
              <li key={item.eventId}>
                {events.get(item.eventId)?.description}: {item.significance}{" "}
                {citations(events.get(item.eventId)?.documentIds ?? [])}
              </li>
            ))}
          </ul>
          <h3>Supported facts</h3>
          <ul>
            {research.supportedFacts.map((item, index) => (
              <li key={index}>
                {item.text} {citations(item.documentIds)}
              </li>
            ))}
          </ul>
          <h3>Contested facts</h3>
          {research.contestedFacts.length ? (
            <ul>
              {research.contestedFacts.map((item, index) => (
                <li key={index}>
                  {item.text} {citations(item.documentIds)}
                </li>
              ))}
            </ul>
          ) : (
            <p>None identified in the saved evidence.</p>
          )}
          <h3>Context</h3>
          {research.context.length ? (
            <ul>
              {research.context.map((item, index) => (
                <li key={index}>
                  {item.text} {citations(item.documentIds)}
                </li>
              ))}
            </ul>
          ) : (
            <p>No sourced context yet.</p>
          )}
          <h3>Kenya and Africa</h3>
          <p>
            {research.kenyaAfricaImpact.status.replaceAll("_", " ")}:{" "}
            {research.kenyaAfricaImpact.text} {citations(research.kenyaAfricaImpact.documentIds)}
          </p>
          <h3>Previous TSD coverage</h3>
          {research.previousCoverage.length ? (
            <ul>
              {research.previousCoverage.map((item) => {
                const story = coverageById.get(item.storyId);
                return (
                  story && (
                    <li key={item.storyId}>
                      <a href={`/article/${story.slug}`}>{story.headline}</a> · {item.relevance}
                    </li>
                  )
                );
              })}
            </ul>
          ) : (
            <p>None retrieved from published TSD stories.</p>
          )}
          <h3>Suggested angle</h3>
          <p>
            {research.editorialAngle.text} {citations(research.editorialAngle.documentIds)}
          </p>
          <h3>Open questions</h3>
          <ul>
            {research.openQuestions.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
          <h3>Risks</h3>
          <ul>
            {research.risks.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
