"use client";

import { send, useAction } from "@/components/newsroom-action";

export function CollectorRetry({
  queue,
  id,
}: {
  queue: "source-fetch" | "candidate-cluster" | "candidate-embed";
  id: string;
}) {
  const { busy, act } = useAction();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        void act(async () => {
          await send("/api/newsroom/collector/retry", { queue, id });
          return { text: "The job will be tried again.", reload: true };
        })
      }
    >
      Retry job
    </button>
  );
}
