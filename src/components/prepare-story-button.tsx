"use client";

import { useState } from "react";

const messages: Record<string, string> = {
  CANDIDATE_UNAVAILABLE: "This lead is no longer available for preparation.",
  CLUSTER_MISMATCH: "This lead has moved to another event group. Refresh the page.",
  SOURCE_NOT_ACTIVE: "Its source is paused. An editor must reactivate the source first.",
  FORBIDDEN: "Only an editor or the owner can prepare a story.",
};

export function PrepareStoryButton({
  candidateId,
  clusterId,
}: {
  candidateId: string;
  clusterId?: string;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function prepare() {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/newsroom/production", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidateId, clusterId }),
      });
      const result = (await response.json()) as { id?: string; code?: string };
      if (!response.ok || !result.id)
        throw new Error(
          messages[result.code ?? ""] ?? "The lead could not be prepared. Try again.",
        );
      window.location.assign(`/newsroom/production/${encodeURIComponent(result.id)}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The lead could not be prepared.");
      setPending(false);
    }
  }

  return (
    <div className="prepare-story-action">
      <button className="newsroom-button" type="button" disabled={pending} onClick={prepare}>
        {pending ? "Preparing…" : "Prepare story"}
      </button>
      <p role="status">{message}</p>
    </div>
  );
}
