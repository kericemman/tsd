"use client";

import { useState } from "react";
import { send, useAction } from "@/components/newsroom-action";

export function SubmissionActions({
  id,
  status,
}: {
  id: string;
  status: "new" | "reviewing" | "accepted" | "rejected";
}) {
  const [reason, setReason] = useState("");
  const { busy, act } = useAction();
  const change = (next: "reviewing" | "accepted" | "rejected") =>
    void act(async () => {
      await send(`/api/newsroom/submissions/${id}/status`, {
        expectedStatus: status,
        status: next,
        reason,
      });
      return {
        text: {
          reviewing: "You are reviewing this tip.",
          accepted: "The tip was accepted.",
          rejected: "The tip was rejected.",
        }[next],
        reload: true,
      };
    });
  return (
    <div className="newsroom-submission-actions">
      <label>
        Review note
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={1000}
        />
      </label>
      <div className="newsroom-actions">
        {status === "new" && (
          <button disabled={busy} onClick={() => change("reviewing")}>
            Start review
          </button>
        )}
        {status === "reviewing" && (
          <>
            <button disabled={busy} onClick={() => change("accepted")}>
              Accept lead
            </button>
            <button disabled={busy || reason.trim().length < 5} onClick={() => change("rejected")}>
              Reject with reason
            </button>
          </>
        )}
      </div>
    </div>
  );
}
