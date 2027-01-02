"use client";

import { useState } from "react";
import { notify, send, useAction } from "@/components/newsroom-action";
import type { EditorialStatus } from "@/modules/editorial/contracts";
import { statusLabels } from "@/modules/newsroom/views";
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
  const { busy, act } = useAction({ refresh: true });
  const [decision, setDecision] = useState<"revision" | "reject" | null>(null);
  const [categories, setCategories] = useState<RevisionCategory[]>([]);

  type Moved = { story: { status: EditorialStatus; revision: number } };
  function moved({ story }: Moved) {
    setStatus(story.status);
    setRevision(story.revision);
    return story;
  }

  const approveAndPublish = () =>
    void act(async () => {
      const steps: EditorialStatus[] =
        status === "ready_for_review"
          ? ["owner_review", "approved", "published"]
          : status === "owner_review"
            ? ["approved", "published"]
            : ["published"];
      let expectedRevision = revision;
      for (const to of steps)
        expectedRevision = moved(
          await send<Moved>(`/api/newsroom/stories/${id}/transition`, { expectedRevision, to }),
        ).revision;
      return "The story is published. Readers can see it now.";
    });

  function decide(to: EditorialStatus) {
    if (["hold", "rejected", "researching"].includes(to) && !reason.trim()) {
      notify("error", "Write a short note to explain this first.");
      return;
    }
    void act(async () => {
      const story = moved(
        await send<Moved>(`/api/newsroom/stories/${id}/transition`, {
          expectedRevision: revision,
          to,
          reason: reason.trim() || undefined,
          categories: to === "editorial_review" ? categories : undefined,
        }),
      );
      setDecision(null);
      setReason("");
      setCategories([]);
      if (story.status === "published") return "The story is published. Readers can see it now.";
      return to === "editorial_review"
        ? "Sent back for changes."
        : `This story is now: ${statusLabels[story.status]}.`;
    });
  }

  function schedule() {
    const date = new Date(scheduledAt);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      notify("error", "Choose a day and time in the future.");
      return;
    }
    void act(async () => {
      moved(
        await send<Moved>(`/api/newsroom/stories/${id}/schedule`, {
          expectedRevision: revision,
          scheduledAt: date.toISOString(),
        }),
      );
      return "The time is saved. You still press Publish yourself when it comes.";
    });
  }

  return (
    <section className="owner-decision" aria-label="Owner decisions">
      <h2>Your decision</h2>
      <p>This story is now: {statusLabels[status]}.</p>
      <div className="owner-decision-buttons">
        {["ready_for_review", "owner_review", "approved"].includes(status) && (
          <button
            type="button"
            className="nr-button-primary"
            disabled={busy || !publicationLive}
            onClick={approveAndPublish}
          >
            Approve and publish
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
              Ask for changes
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDecision("reject");
                setReason("");
              }}
            >
              Reject
            </button>
          </>
        )}
        {status === "owner_review" && (
          <>
            <button type="button" disabled={busy} onClick={() => decide("researching")}>
              Ask for more research
            </button>
            <button type="button" disabled={busy} onClick={() => decide("hold")}>
              Put on hold
            </button>
          </>
        )}
        {status === "approved" && (
          <>
            <button
              type="button"
              disabled={busy || !publicationLive}
              onClick={() => decide("published")}
            >
              Publish now
            </button>
            <button type="button" disabled={busy} onClick={() => decide("hold")}>
              Put on hold
            </button>
          </>
        )}
        {status === "scheduled" && (
          <button
            type="button"
            disabled={busy || !publicationLive}
            onClick={() => decide("published")}
          >
            Publish now
          </button>
        )}
      </div>
      {!publicationLive && ["approved", "scheduled"].includes(status) && (
        <p>Publishing is switched off on this site.</p>
      )}
      {!publicationLive && ["ready_for_review", "owner_review"].includes(status) && (
        <p>Publishing is switched off on this site.</p>
      )}
      {decision && ["ready_for_review", "owner_review"].includes(status) && (
        <div className="owner-schedule">
          <label>
            {decision === "revision" ? "What should change?" : "Why are you rejecting it?"}
            <textarea value={reason} rows={3} onChange={(event) => setReason(event.target.value)} />
          </label>
          {decision === "revision" && (
            <fieldset>
              <legend>What is it about? (optional)</legend>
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
            onClick={() => decide(decision === "revision" ? "editorial_review" : "rejected")}
          >
            {decision === "revision" ? "Send back" : "Reject story"}
          </button>
          <button type="button" onClick={() => setDecision(null)}>
            Cancel
          </button>
        </div>
      )}
      {["owner_review", "approved"].includes(status) && !decision && (
        <label>
          Note (optional for publishing)
          <textarea value={reason} rows={3} onChange={(event) => setReason(event.target.value)} />
        </label>
      )}
      {status === "approved" && (
        <div className="owner-schedule">
          <label>
            Publish later
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(event) => setScheduledAt(event.target.value)}
            />
          </label>
          <button type="button" disabled={busy || !scheduledAt} onClick={schedule}>
            Schedule
          </button>
        </div>
      )}
    </section>
  );
}
