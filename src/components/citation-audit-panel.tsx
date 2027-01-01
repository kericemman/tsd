"use client";

import { useState } from "react";
import type { CitationAudit } from "@/modules/newsroom/citation-audit";

export function CitationAuditPanel({
  storyId,
  initialReport,
}: {
  storyId: string;
  initialReport: CitationAudit | null;
}) {
  const [report, setReport] = useState(initialReport);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function run() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/stories/${storyId}/citation-audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      setReport(result.report);
      setMessage("Audit saved for this revision. Findings remain advisory.");
    } catch (error) {
      setMessage(error instanceof Error ? `Audit failed: ${error.message}` : "Audit failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="newsroom-panel" aria-label="Citation and evidence audit">
      <p className="eyebrow">Citation & evidence</p>
      <h2>Check this revision</h2>
      <p>
        Find missing source links, recorded contradictions and broken URLs. This check cannot verify
        facts or change a claim’s editorial status.
      </p>
      <button type="button" disabled={busy} onClick={() => void run()}>
        {busy ? "Checking sources…" : report ? "Run again" : "Run citation audit"}
      </button>
      <p role="status">{message}</p>
      {report && (
        <div>
          <p>
            Revision {report.revision} · {report.status.replaceAll("_", " ")} ·{" "}
            {report.findings.length} finding(s)
          </p>
          <h3>Findings</h3>
          {report.findings.length ? (
            <ul>
              {report.findings.map((finding, index) => (
                <li key={`${finding.kind}-${index}`}>
                  <strong>{finding.severity}</strong> · {finding.message}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              No structural citation or recorded contradiction warnings. Source text still needs
              human review.
            </p>
          )}
          <h3>Source links</h3>
          <ul>
            {report.sources.map((source) => (
              <li key={source.id}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.url}
                </a>{" "}
                —{" "}
                {source.reachable === true
                  ? "reachable"
                  : source.reachable === false
                    ? "unreachable"
                    : "not confirmed"}{" "}
                ({source.detail})
              </li>
            ))}
          </ul>
          <h3>Possible factual statements</h3>
          <p>
            Suggested mappings come from each paragraph’s citation. They do not prove the statement.
          </p>
          <ul>
            {(report.proposedClaims ?? []).map((claim, index) => (
              <li key={`${claim.blockIndex}-${index}`}>
                Block {claim.blockIndex + 1}: {claim.text} · {claim.suggestedSourceIds.length}{" "}
                source suggestion(s)
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
