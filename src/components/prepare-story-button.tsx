"use client";

import { send, useAction } from "@/components/newsroom-action";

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
  const { busy, act } = useAction();
  const prepare = () =>
    void act(async () => {
      const { id } = await send<{ id: string }>(
        "/api/newsroom/production",
        { candidateId, clusterId },
        { problems: messages },
      );
      return {
        text: "The story is ready to prepare.",
        go: `/newsroom/production/${encodeURIComponent(id)}`,
      };
    });

  return (
    <div className="prepare-story-action">
      <button className="newsroom-button" type="button" disabled={busy} onClick={prepare}>
        Prepare story
      </button>
    </div>
  );
}
