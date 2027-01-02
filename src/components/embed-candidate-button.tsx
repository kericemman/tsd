"use client";

import { send, useAction } from "@/components/newsroom-action";

export function EmbedCandidateButton({ candidateId }: { candidateId: string }) {
  const { busy, act } = useAction();
  const enqueue = () =>
    void act(async () => {
      await send(`/api/newsroom/candidates/${candidateId}/embed`);
      return "Started. Reload this page in a minute to see the result.";
    });
  return (
    <div>
      <button className="newsroom-button" type="button" disabled={busy} onClick={enqueue}>
        Build similarity index
      </button>
    </div>
  );
}
