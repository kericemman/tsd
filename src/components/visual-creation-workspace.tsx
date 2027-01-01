"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProductionJob } from "@/modules/production/workflow";
import type { VisualPack } from "@/modules/production/visual";

export function VisualCreationWorkspace({
  job,
  initialPack,
  canReview,
}: {
  job: ProductionJob;
  initialPack: VisualPack | null;
  canReview: boolean;
}) {
  const router = useRouter();
  const [pack, setPack] = useState(initialPack);
  const [concept, setConcept] = useState(initialPack?.concept ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active =
    job.stage === "visual_creation" && ["queued", "running", "failed"].includes(job.state);
  const canRetry = job.state !== "failed" || Boolean(job.issue?.retryable);
  useEffect(() => {
    if (pack?.status !== "generating") return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/newsroom/production/${job.id}/visual`, {
          cache: "no-store",
        });
        if (response.ok) {
          const result = await response.json();
          setPack(result.pack);
          if (result.pack?.status === "failed") {
            setMessage("Generation stopped. Review the error before submitting another request.");
            router.refresh();
          }
          if (result.pack?.status === "pending_review")
            setMessage("Illustration generated. Review its context before approval.");
        }
      } catch {
        /* Keep polling while the worker is running. */
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [job.id, pack?.status, router]);
  async function act(input: Record<string, unknown>) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${job.id}/visual`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      setPack(result.pack);
      if (input.type === "complete") window.location.reload();
      else
        setMessage(
          input.type === "generate"
            ? "Illustration queued. This panel will update when it is ready."
            : "Decision saved.",
        );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Visual action failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="newsroom-panel visual-creation-workspace" aria-label="Visual creation">
      <p className="eyebrow">VISUAL CREATION</p>
      <h2>Make the image serve the story</h2>
      <p>
        Conceptual art is optional. Use it only where an official or licensed cover cannot explain
        an abstract idea. Generated art is labelled, private until review, and never presented as a
        photograph of an event.
      </p>
      {active && job.state === "failed" && (
        <p role="status">
          {canRetry
            ? "The visual stage failed. You can submit a fresh illustration request."
            : "This stage needs an editor to resolve the production exception before retrying."}
        </p>
      )}
      {pack && (
        <p>
          <strong>Status:</strong> {pack.status.replaceAll("_", " ")}{" "}
          {pack.decision && `· ${pack.decision.replaceAll("_", " ")}`}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {pack?.status === "failed" && (
        <p role="alert">
          Generation failed: {pack.errorCode ?? "UNKNOWN_ERROR"}.
          {canRetry
            ? " Review the concept and submit a new request below."
            : " Resolve the production exception before requesting another image."}
        </p>
      )}
      {job.stage === "visual_creation" && job.state === "needs_attention" && (
        <p role="alert">
          Visual generation needs attention. Use the production exception controls below to review
          the provider outcome before retrying.
        </p>
      )}
      {pack?.assetId && (
        <figure className="visual-art-preview">
          {/* Authenticated newsroom preview; the file is not exposed as a public story asset. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/newsroom/production/${job.id}/visual/asset`}
            alt="Conceptual illustration awaiting editorial review"
          />
          <figcaption>
            TSD illustration · {pack.model} · {pack.promptVersion}
          </figcaption>
        </figure>
      )}
      {pack?.prompt && (
        <details>
          <summary>Generation prompt and provenance</summary>
          <pre>{pack.prompt}</pre>
          <p>
            Generated{" "}
            {pack.generatedAt
              ? new Date(pack.generatedAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })
              : "in progress"}
          </p>
        </details>
      )}
      {active &&
        canReview &&
        canRetry &&
        (!pack || ["planning", "failed"].includes(pack.status)) && (
          <div className="media-review-form">
            <label>
              Why no illustration is needed
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={500}
              />
            </label>
            <button
              type="button"
              disabled={busy || note.trim().length < 10}
              onClick={() => void act({ type: "skip", rationale: note })}
            >
              Continue without illustration
            </button>
            <label>
              Concept to illustrate
              <textarea
                value={concept}
                onChange={(event) => setConcept(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder="Describe the abstract idea the reader needs help understanding."
              />
            </label>
            <button
              type="button"
              disabled={busy || concept.trim().length < 15}
              onClick={() => void act({ type: "generate", concept })}
            >
              {busy ? "Queuing illustration…" : "Generate conceptual illustration"}
            </button>
            <small>
              This authorizes one paid image request for this story. The result stays private until
              reviewed.
            </small>
          </div>
        )}
      {active && canReview && pack?.status === "pending_review" && (
        <div className="media-review-form">
          <label>
            Context, accuracy and suitability review
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={500}
            />
          </label>
          <div className="media-review-actions">
            <button
              type="button"
              disabled={busy || note.trim().length < 10}
              onClick={() => void act({ type: "review", approved: true, note })}
            >
              Approve illustration
            </button>
            <button
              type="button"
              disabled={busy || note.trim().length < 10}
              onClick={() => void act({ type: "review", approved: false, note })}
            >
              Reject illustration
            </button>
          </div>
        </div>
      )}
      {active && canReview && pack?.status === "ready" && (
        <button type="button" disabled={busy} onClick={() => void act({ type: "complete" })}>
          Complete visual stage
        </button>
      )}
      {pack?.reviewNote && <p>Editor review: {pack.reviewNote}</p>}
      {pack?.rationale && <p>Decision: {pack.rationale}</p>}
    </section>
  );
}
