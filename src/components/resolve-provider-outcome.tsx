"use client";

import { send, useAction } from "@/components/newsroom-action";

export function ResolveProviderOutcome({
  productionId,
  executionId,
}: {
  productionId: string;
  executionId: string;
}) {
  const { busy, act } = useAction();

  function resolve() {
    const note = window.prompt(
      "Record how you verified the provider did not execute this request. A retry may incur a new charge.",
    );
    if (!note) return;
    void act(async () => {
      await send(`/api/newsroom/production/${productionId}/executions/${executionId}/resolve`, {
        action: "confirm_not_executed",
        note,
      });
      return { text: "Saved. This step can be tried again.", reload: true };
    });
  }

  return (
    <div>
      <button type="button" onClick={resolve} disabled={busy}>
        I confirmed the provider did not execute — allow retry
      </button>
    </div>
  );
}
