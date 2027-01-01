"use client";

import { useState } from "react";
import type { EditorialStatus } from "@/modules/editorial/contracts";
import { revisionCategories, type RevisionCategory } from "@/modules/production/revision-routing";

export function OwnerReviewActions({
  id,
  initialStatus,
  initialRevision,
  publicationLive,
}: {
  id: string;
  initialStatus: EditorialStatus;
  initialRevision: number;
  publicationLive: boolean;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [revision, setRevision] = useState(initialRevision);
  const [reason, setReason] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [decision, setDecision] = useState<"revision" | "reject" | null>(null);
  const [categories, setCategories] = useState<RevisionCategory[]>([]);

  async function approveAndPublish() {
    if (busy || !publicationLive) return;
    setBusy(true);
    setMessage("");
    let currentRevision = revision;
    let currentStatus = status;
    try {
      const steps: EditorialStatus[] =
        status === "ready_for_review"
          ? ["owner_review", "approved", "published"]
          : status === "owner_review"
            ? ["approved", "published"]
            : ["published"];
      for (const to of steps) {
        const response = await fetch(`/api/newsroom/stories/${id}/transition`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedRevision: currentRevision, to }),
        });
        const result = await response.json();
        if (!response.ok) {
          setMessage(
            `Publication stopped: ${result.code ?? response.status}. Refresh to inspect the current story.`,
          );
          return;
        }
        currentRevision = result.story.revision;
        currentStatus = result.story.status;
        setRevision(currentRevision);
        setStatus(currentStatus);
      }
      setMessage("Story published.");
    } catch {
      setMessage("Publication could not finish. Refresh to check the current status.");
    } finally {
      setBusy(false);
    }
  }

  async function act(to: EditorialStatus) {
    if (busy) return;
    if (["hold", "rejected", "researching"].includes(to) && !reason.trim()) {
      setMessage("Explain this decision before continuing.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/stories/${id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: revision,
          to,
          reason: reason.trim() || undefined,
          categories: to === "editorial_review" ? categories : undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(
          `Decision blocked: ${result.code ?? response.status}. Refresh to check the latest story and quality gate.`,
        );
        return;
      }
      setStatus(result.story.status);
      setRevision(result.story.revision);
      setDecision(null);
      setReason("");
      setCategories([]);
      setMessage(
        to === "editorial_review"
          ? "Revision requested. The production workspace now shows the next work required."
          : `Story moved to ${result.story.status.replaceAll("_", " ")}.`,
      );
    } catch {
      setMessage("Could not complete the decision. Try again after checking the connection.");
    } finally {
      setBusy(false);
    }
  }

  async function schedule() {
    if (busy || !scheduledAt) return;
    const date = new Date(scheduledAt);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      setMessage("Choose a future date and time.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/stories/${id}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: revision, scheduledAt: date.toISOString() }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(`Scheduling blocked: ${result.code ?? response.status}`);
        return;
      }
      setStatus(result.story.status);
      setRevision(result.story.revision);
      setMessage("Scheduled. Publication still requires an owner action.");
    } catch {
      setMessage("Could not schedule the story.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="owner-decision" aria-label="Owner decisions">
      <p className="eyebrow">Owner decision</p>
      <h2>{status.replaceAll("_", " ")}</h2>
      <p>Decisions are recorded against your staff account and the exact story revision.</p>
      <div className="owner-decision-buttons">
        {["ready_for_review", "owner_review", "approved"].includes(status) && (
          <button
            type="button"
            disabled={busy || !publicationLive}
            onClick={() => void approveAndPublish()}
          >
            {busy ? "Publishing…" : "Approve and publish"}
          </button>
        )}
        {["ready_for_review", "owner_review"].includes(status) && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDecision("revision");
                setReason("");
                setCategories([]);
              }}
            >
              Return for revision
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDecision("reject");
                setReason("");
              }}
            >
              Reject story
            </button>
          </>
        )}
        {status === "owner_review" && (
          <>
            <button type="button" disabled={busy} onClick={() => void act("researching")}>
              Request research
            </button>
            <button type="button" disabled={busy} onClick={() => void act("hold")}>
              Put on hold
            </button>
          </>
        )}
        {status === "approved" && (
          <>
            <button
              type="button"
              disabled={busy || !publicationLive}
              onClick={() => void act("published")}
            >
              Publish now
            </button>
            <button type="button" disabled={busy} onClick={() => void act("hold")}>
              Put on hold
            </button>
          </>
        )}
        {status === "scheduled" && (
          <button
            type="button"
            disabled={busy || !publicationLive}
            onClick={() => void act("published")}
          >
            Publish scheduled story
          </button>
        )}
      </div>
      {!publicationLive && ["approved", "scheduled"].includes(status) && (
        <p>Public publication is disabled for this environment.</p>
      )}
      {!publicationLive && ["ready_for_review", "owner_review"].includes(status) && (
        <p>Publication is disabled in this environment.</p>
      )}
      {decision && ["ready_for_review", "owner_review"].includes(status) && (
        <div className="owner-schedule">
          <label>
            {decision === "revision" ? "Revision instructions" : "Reason for rejection"}
            <textarea value={reason} rows={3} onChange={(event) => setReason(event.target.value)} />
          </label>
          {decision === "revision" && (
            <fieldset>
              <legend>Feedback categories (optional)</legend>
              {revisionCategories.map((category) => (
                <label key={category}>
                  <input
                    type="checkbox"
                    checked={categories.includes(category)}
                    onChange={(event) =>
                      setCategories((previous) =>
                        event.target.checked
                          ? [...previous, category]
                          : previous.filter((item) => item !== category),
                      )
                    }
                  />
                  {category.replaceAll("_", " ")}
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            disabled={busy || !reason.trim()}
            onClick={() => void act(decision === "revision" ? "editorial_review" : "rejected")}
          >
            Confirm {decision === "revision" ? "return" : "rejection"}
          </button>
          <button type="button" onClick={() => setDecision(null)}>
            Cancel
          </button>
        </div>
      )}
      {["owner_review", "approved"].includes(status) && !decision && (
        <label>
          Decision note or research request
          <textarea value={reason} rows={3} onChange={(event) => setReason(event.target.value)} />
        </label>
      )}
      {status === "approved" && (
        <div className="owner-schedule">
          <label>
            Schedule for a future time
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(event) => setScheduledAt(event.target.value)}
            />
          </label>
          <button type="button" disabled={busy || !scheduledAt} onClick={() => void schedule()}>
            Schedule
          </button>
        </div>
      )}
      <p role="status" className="owner-decision-status">
        {message}
      </p>
    </section>
  );
}
