"use client";

import Link from "next/link";
import { useState } from "react";
import type { EditorialException, ExceptionGroup } from "@/modules/production/editorial-exceptions";
import type { EditorialDecision } from "@/modules/production/editorial-decisions";

const groups: ExceptionGroup[] = [
  "Evidence and contradictions",
  "Source independence",
  "Media rights",
  "Story quality",
  "Originality and legal review",
];

export function EditorialExceptionDesk({
  jobId,
  storyId,
  issues,
  canSignOff,
  canRetry,
  currentRevision,
  boundRevision,
  needsOwnerPreparation,
}: {
  jobId: string;
  storyId?: string;
  issues: EditorialException[];
  canSignOff: boolean;
  canRetry: boolean;
  currentRevision?: number;
  boundRevision?: number;
  needsOwnerPreparation: boolean;
}) {
  const [note, setNote] = useState("");
  const [originalityChecked, setOriginalityChecked] = useState(false);
  const [legalRiskChecked, setLegalRiskChecked] = useState(false);
  const [decisions, setDecisions] = useState<
    Record<string, Omit<EditorialDecision, "exceptionId">>
  >({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const blockers = issues.filter((item) => item.blocking);
  const warnings = issues.filter((item) => !item.blocking);
  const completeDecisions = warnings.every((issue) => {
    const decision = decisions[issue.id];
    return Boolean(decision?.disposition && decision.note.trim().length >= 10);
  });
  const remaining = [
    ...(!originalityChecked ? ["Confirm the originality check."] : []),
    ...(!legalRiskChecked ? ["Confirm the legal and reputational review."] : []),
    ...(note.trim().length < 20 ? ["Add a review note of at least 20 characters."] : []),
    ...(!completeDecisions ? ["Choose a decision and add a note for each warning above."] : []),
  ];
  const stale = Boolean(currentRevision && boundRevision && currentRevision !== boundRevision);

  async function post(path: string, body: object) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${jobId}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The review could not be saved.");
      setBusy(false);
    }
  }

  return (
    <section className="newsroom-panel exception-desk" aria-label="Editor exception desk">
      <div className="research-heading">
        <div>
          <p className="eyebrow">HUMAN EDITOR REVIEW</p>
          <h2>Resolve before owner review</h2>
        </div>
        <span className="desk-status" data-state={blockers.length ? "needs_attention" : "queued"}>
          {blockers.length ? `${blockers.length} to resolve` : "Checks clear"}
        </span>
      </div>
      <p>
        {blockers.length
          ? "Resolve the blocking items below before signing off."
          : "Review any warnings, confirm the two checks and add a short note. Then send the story to the owner."}
      </p>
      {storyId && (
        <p>
          <Link href={`/newsroom/story/${storyId}`}>Open story editor →</Link>
        </p>
      )}
      {blockers.length > 0 && (
        <div role="status">
          <strong>Sign-off is waiting on {blockers.length} blocking item(s).</strong>
          {canSignOff && needsOwnerPreparation ? (
            <>
              <p>
                Prepare the current story for owner review and refresh its citation audit. Your
                sign-off is still required.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void post("editorial/prepare", {})}
              >
                {busy ? "Preparing…" : "Prepare for owner review"}
              </button>
            </>
          ) : (
            <p>
              Open the story editor above to resolve the listed issues. Return to this page
              afterward.
            </p>
          )}
        </div>
      )}
      <div className="exception-groups">
        {groups.map((group) => {
          const entries = issues.filter((item) => item.group === group);
          return (
            <section className="exception-group" key={group}>
              <h3>{group}</h3>
              {entries.length ? (
                <ul>
                  {entries.map((entry, index) => (
                    <li key={entry.id || `${group}-${index}`} data-blocking={entry.blocking}>
                      <strong>{entry.blocking ? "Fix" : "Review"}</strong> {entry.message}
                      {!entry.blocking && canSignOff && (
                        <div className="exception-warning-decision">
                          <label>
                            Disposition
                            <select
                              value={decisions[entry.id]?.disposition ?? ""}
                              onChange={(event) =>
                                setDecisions((current) => ({
                                  ...current,
                                  [entry.id]: {
                                    disposition: event.target.value as "accepted" | "mitigated",
                                    note: current[entry.id]?.note ?? "",
                                  },
                                }))
                              }
                            >
                              <option value="">Choose a decision</option>
                              <option value="mitigated">Mitigated</option>
                              <option value="accepted">Accept remaining risk</option>
                            </select>
                          </label>
                          <label>
                            Editor note
                            <textarea
                              rows={2}
                              maxLength={300}
                              minLength={10}
                              value={decisions[entry.id]?.note ?? ""}
                              onChange={(event) =>
                                setDecisions((current) => ({
                                  ...current,
                                  [entry.id]: {
                                    disposition:
                                      current[entry.id]?.disposition ?? ("" as "accepted"),
                                    note: event.target.value,
                                  },
                                }))
                              }
                              placeholder="Explain why this warning is resolved or acceptable."
                            />
                          </label>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No recorded issues.</p>
              )}
            </section>
          );
        })}
      </div>
      {storyId && (
        <p>
          <Link href={`/newsroom/story/${storyId}`}>
            Open story editor and choose Ready for owner →
          </Link>
        </p>
      )}
      {canSignOff && stale && (
        <button type="button" disabled={busy} onClick={() => void post("story-revision", {})}>
          {busy ? "Updating…" : `Use latest story version (${currentRevision})`}
        </button>
      )}
      {canRetry && (
        <button type="button" disabled={busy} onClick={() => void post("editorial/retry", {})}>
          {busy ? "Retrying…" : "Retry editor review"}
        </button>
      )}
      {canSignOff && (
        <div className="exception-signoff">
          <h3>Editor sign-off</h3>
          <label>
            <input
              type="checkbox"
              checked={originalityChecked}
              onChange={(event) => setOriginalityChecked(event.target.checked)}
            />{" "}
            I checked the copy for originality against its sources.
          </label>
          <label>
            <input
              type="checkbox"
              checked={legalRiskChecked}
              onChange={(event) => setLegalRiskChecked(event.target.checked)}
            />{" "}
            I assessed legal and reputational risks and the remaining warnings.
          </label>
          <label htmlFor="editorial-review-note">Review note (at least 20 characters)</label>
          <textarea
            id="editorial-review-note"
            rows={4}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Record what you checked, what was changed, and any residual risk for the owner."
          />
          <div role="status" aria-live="polite">
            {remaining.length ? (
              <>
                <strong>Before you can sign off</strong>
                <ul>
                  {remaining.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Ready to send to the owner for a final decision.</p>
            )}
          </div>
          <button
            type="button"
            disabled={
              busy ||
              blockers.length > 0 ||
              stale ||
              !originalityChecked ||
              !legalRiskChecked ||
              note.trim().length < 20 ||
              !completeDecisions
            }
            onClick={() =>
              void post("editorial", {
                note,
                originalityChecked,
                legalRiskChecked,
                decisions: warnings.map((issue) => ({
                  exceptionId: issue.id,
                  ...decisions[issue.id],
                })),
              })
            }
          >
            {busy ? "Saving…" : "Sign off for owner review"}
          </button>
        </div>
      )}
      {message && (
        <p role="alert" className="form-error">
          {message}
        </p>
      )}
    </section>
  );
}
