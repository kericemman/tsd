"use client";

import { useState } from "react";

export function ResolveProviderOutcome({
  productionId,
  executionId,
}: {
  productionId: string;
  executionId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function resolve() {
    const note = window.prompt(
      "Record how you verified the provider did not execute this request. A retry may incur a new charge.",
    );
    if (!note) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/newsroom/production/${productionId}/executions/${executionId}/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "confirm_not_executed", note }),
        },
      );
      const result = (await response.json()) as { code?: string };
      if (!response.ok) throw new Error(result.code ?? "Could not resolve provider outcome.");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not resolve provider outcome.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={resolve} disabled={busy}>
        {busy ? "Saving…" : "I confirmed the provider did not execute — allow retry"}
      </button>
      {message && <p role="alert">{message}</p>}
    </div>
  );
}
