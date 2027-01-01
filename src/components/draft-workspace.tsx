"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DraftPack } from "@/modules/production/draft-contract";
import type { ProductionJob } from "@/modules/production/workflow";

export function DraftWorkspace({
  job,
  initialPack,
  canGenerate,
  facts,
  sources,
  latestStoryRevision,
}: {
  job: ProductionJob;
  initialPack: DraftPack | null;
  canGenerate: boolean;
  facts: string[];
  sources: Record<string, string>;
  latestStoryRevision?: number;
}) {
  const [pack, setPack] = useState(initialPack);
  const [state, setState] = useState(job.state);
  const [stage, setStage] = useState(job.stage);
  const [issue, setIssue] = useState(job.issue);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (
      stage !== "draft" ||
      !["queued", "running"].includes(state) ||
      (state === "queued" && !busy)
    )
      return;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/newsroom/production/${job.id}/draft`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const result = await response.json();
        setPack(result.pack);
        setState(result.state);
        setStage(result.stage);
        setIssue(result.issue);
        if (result.pack || result.state === "failed") setBusy(false);
      } catch {
        /* Keep the current state until the next poll. */
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [busy, job.id, stage, state]);
  async function generate() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${job.id}/draft`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      setState("running");
      setMessage(
        result.queued
          ? "Draft queued. The worker is preparing it."
          : "Draft generation is already queued or running.",
      );
    } catch (error) {
      setBusy(false);
      setMessage(error instanceof Error ? error.message : "Could not queue draft.");
    }
  }
  async function rebind() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${job.id}/story-revision`, {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? `HTTP ${response.status}`);
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sync the story revision.");
      setBusy(false);
    }
  }
  return (
    <section className="newsroom-panel draft-workspace" aria-label="Original editorial draft">
      <p className="eyebrow">ORIGINAL EDITORIAL DRAFT</p>
      <h2>Source-backed first draft</h2>
      <p>
        The agent writes from the research facts, maps each paragraph to reviewed source extracts,
        and opens the result in TipTap. Its claims remain unverified until an editor checks them.
      </p>
      {message && <p role="status">{message}</p>}
      {issue && (
        <p role="alert" className="form-error">
          {issue.code}: {issue.detail}
        </p>
      )}
      {pack ? (
        <div>
          <h3>{pack.output.headline}</h3>
          <p>{pack.output.standfirst}</p>
          <p>
            {pack.factMappings.length} cited body blocks · {pack.model} · {pack.promptVersion}
          </p>
          <details>
            <summary>Inspect paragraph evidence</summary>
            <ol>
              {pack.factMappings.map((mapping) => (
                <li key={mapping.blockIndex}>
                  <strong>Body block {mapping.blockIndex + 1}</strong>
                  <p>{mapping.text}</p>
                  <p>
                    Research facts:{" "}
                    {mapping.factIndexes
                      .map((index) => facts[index])
                      .filter(Boolean)
                      .join(" · ") || "Supported Kenya/Africa context"}
                  </p>
                  <p>Sources: {mapping.documentIds.map((id) => sources[id] ?? id).join(" · ")}</p>
                </li>
              ))}
            </ol>
          </details>
          {pack.suggestedCover && (
            <p>
              Suggested cover: {pack.suggestedCover.kind}. {pack.suggestedCover.note}
            </p>
          )}
          <Link href={`/newsroom/story/${pack.storyId}`}>Open draft in TipTap →</Link>
          {canGenerate &&
            latestStoryRevision &&
            job.storyBinding &&
            latestStoryRevision > job.storyBinding.revision && (
              <p>
                <button type="button" disabled={busy} onClick={() => void rebind()}>
                  Sync edited revision {latestStoryRevision} for citation review
                </button>
              </p>
            )}
          <details>
            <summary>Provenance and editor warnings</summary>
            <ul>
              {pack.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </details>
        </div>
      ) : (
        <>
          <p>Status: {state.replaceAll("_", " ")}</p>
          {canGenerate && stage === "draft" && ["queued", "failed"].includes(state) && (
            <button type="button" disabled={busy} onClick={() => void generate()}>
              {busy
                ? "Preparing draft…"
                : state === "failed"
                  ? "Retry draft"
                  : "Generate original draft"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
