"use client";

import { useState } from "react";
import { send, useAction } from "@/components/newsroom-action";
import type { CitationAudit } from "@/modules/newsroom/citation-audit";

export function CitationAuditPanel({
  storyId,
  initialReport,
}: {
  storyId: string;
  initialReport: CitationAudit | null;
}) {
  const [report, setReport] = useState(initialReport);
  const { busy, act } = useAction();

  const run = () =>
    void act(async () => {
      const result = await send<{ report: CitationAudit }>(
        `/api/newsroom/stories/${storyId}/citation-audit`,
      );
      setReport(result.report);
      const found = result.report.findings.length;
      return found
        ? `The check is done. ${found} to look at.`
        : "The check is done. Nothing missing.";
    });

  return (
    <section className="newsroom-panel" aria-label="Citation and evidence audit">
      <h2>Check the sources</h2>
      <p>
        Looks for missing or broken source links. It cannot tell you whether the facts are true.
      </p>
      <button type="button" disabled={busy} onClick={run}>
        {report ? "Check again" : "Check now"}
      </button>
      {report && (
        <div>
          <p>
            Version {report.revision} · {report.status.replaceAll("_", " ")} ·{" "}
            {report.findings.length} to look at
          </p>
          <h3>What we found</h3>
          {report.findings.length ? (
            <ul>
              {report.findings.map((finding, index) => (
                <li key={`${finding.kind}-${index}`}>
                  <strong>{finding.severity}</strong> · {finding.message}
                </li>
              ))}
            </ul>
          ) : (
            <p>No missing sources. Please still read the sources yourself.</p>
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
                  ? "opens"
                  : source.reachable === false
                    ? "does not open"
                    : "not checked"}{" "}
                ({source.detail})
              </li>
            ))}
          </ul>
          <h3>Facts to read carefully</h3>
          <p>The source linked to a paragraph does not prove that the sentence is true.</p>
          <ul>
            {(report.proposedClaims ?? []).map((claim, index) => (
              <li key={`${claim.blockIndex}-${index}`}>
                Paragraph {claim.blockIndex + 1}: {claim.text} · {claim.suggestedSourceIds.length}{" "}
                {claim.suggestedSourceIds.length === 1 ? "source" : "sources"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
