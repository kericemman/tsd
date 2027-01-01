"use client";

import Link from "next/link";
import { useState } from "react";

export function CitationHandoffPanel({
  jobId,
  storyId,
  revision,
  blockingCount,
  auditId,
  canResolve,
  sources,
}: {
  jobId: string;
  storyId: string;
  revision: number;
  blockingCount: number;
  auditId?: string;
  canResolve: boolean;
  sources: { id: string; title: string; publisher: string; url: string }[];
}) {
  const [note, setNote] = useState("Reviewed the article against the recorded source passages.");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const ready = Boolean(auditId) && blockingCount === 0;

  async function handoff() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${jobId}/citation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, sourceReviewConfirmed: confirmed }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not complete citation review.");
      setBusy(false);
    }
  }

  return (
    <section className="newsroom-panel citation-handoff-panel" aria-label="Citation handoff">
      <p className="eyebrow">CURRENT ACTION · CITATIONS</p>
      <h2>Review sources and continue</h2>
      <p>
        Review the article and its source passages for revision {revision}. The automated audit
        finds structural warnings; it does not establish that the claims are true.
      </p>
      <Link className="citation-review-link" href={`/newsroom/story/${storyId}/review`}>
        Read article and citation audit →
      </Link>
      {sources.length > 0 && (
        <ul className="citation-source-list">
          {sources.map((source) => (
            <li key={source.id}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.title} ↗
              </a>
              <small>{source.publisher}</small>
            </li>
          ))}
        </ul>
      )}
      <p role="status">
        {!auditId
          ? "Run the citation audit for this revision before handoff."
          : blockingCount
            ? `${blockingCount} blocking finding(s). Correct the story and rerun the audit.`
            : "No blocking audit findings. Human source review is still required."}
      </p>
      {canResolve && ready && (
        <div className="citation-handoff-form">
          <label htmlFor="citation-review-note">Review note (editable)</label>
          <textarea
            id="citation-review-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="What source passages did you check? Record any remaining uncertainty."
          />
          <label className="citation-handoff-check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I reviewed the article against its cited sources for this revision.
          </label>
          <button
            type="button"
            disabled={busy || !confirmed || note.trim().length < 10}
            onClick={() => void handoff()}
          >
            {busy ? "Saving review…" : "Confirm source review and continue"}
          </button>
          {message && <p role="alert">{message}</p>}
        </div>
      )}
    </section>
  );
}
