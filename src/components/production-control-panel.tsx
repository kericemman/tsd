"use client";

import { useState } from "react";
import { send, useAction } from "@/components/newsroom-action";

export function ProductionControlPanel({
  productionId,
  initialPaused,
  initialPausedStages,
  currentStage,
  cancellationRequested: initialCancellationRequested,
  reason: initialReason,
  canControl,
  globalPaused,
  pauseOverride,
  selectionMode,
  canGrantPauseOverride,
}: {
  productionId: string;
  initialPaused: boolean;
  initialPausedStages: string[];
  currentStage: string;
  cancellationRequested: boolean;
  reason?: string;
  canControl: boolean;
  globalPaused: boolean;
  pauseOverride: {
    id: string;
    productionId: string;
    reason: string;
    grantedAt: string;
    expiresAt: string;
    stages: string[];
  } | null;
  selectionMode: "manual" | "automatic";
  canGrantPauseOverride: boolean;
}) {
  const [paused, setPaused] = useState(initialPaused);
  const [pausedStages, setPausedStages] = useState(initialPausedStages);
  const [cancellationRequested, setCancellationRequested] = useState(initialCancellationRequested);
  const [reason, setReason] = useState(initialReason ?? "");
  const { busy, act } = useAction();

  const control = `/api/newsroom/production/${productionId}/control`;
  const toggle = () =>
    void act(async () => {
      const result = await send<{ paused: boolean }>(control, { paused: !paused, reason });
      setPaused(result.paused);
      return result.paused ? "This story is paused." : "This story continues.";
    });
  const toggleStage = () =>
    void act(async () => {
      const nextPaused = !pausedStages.includes(currentStage);
      const result = await send<{ pausedStages: string[] }>(control, {
        stage: currentStage,
        paused: nextPaused,
        reason,
      });
      setPausedStages(result.pausedStages);
      return nextPaused ? "This step is paused." : "This step continues.";
    });
  const requestCancellation = () =>
    void act(async () => {
      await send(`/api/newsroom/production/${productionId}/cancel`, { note: reason });
      setCancellationRequested(true);
      return "Stop requested. Press Confirm stop to finish.";
    });
  const acknowledgeCancellation = () =>
    void act(async () => {
      await send(`/api/newsroom/production/${productionId}/cancel`, { acknowledge: true });
      return { text: "This story is stopped.", reload: true };
    });
  const setPauseOverride = (operation: "grant_pause_override" | "revoke_pause_override") =>
    void act(async () => {
      await send(control, { operation, reason });
      return {
        text:
          operation === "grant_pause_override"
            ? "This story may continue. Everything else stays paused."
            : "The permission was taken back.",
        reload: true,
      };
    });

  return (
    <section className="production-control-panel" aria-labelledby="production-control-title">
      <div>
        <h2 id="production-control-title">
          {globalPaused
            ? "Automation is paused"
            : paused
              ? "This story is paused"
              : "This story can continue"}
        </h2>
        <p>
          {globalPaused
            ? "The owner can let this one story continue. Everything else stays paused."
            : paused
              ? reason || "An editor paused this story."
              : "Pause this story if it needs a closer look."}
        </p>
      </div>
      {canControl && (
        <div className="production-control-actions">
          <label>
            <span>Why? (at least 8 letters)</span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={300}
              minLength={8}
            />
          </label>
          <button type="button" onClick={toggle} disabled={busy || reason.trim().length < 8}>
            {paused ? "Continue story" : "Pause story"}
          </button>
          <button type="button" onClick={toggleStage} disabled={busy || reason.trim().length < 8}>
            {pausedStages.includes(currentStage) ? "Continue this step" : "Pause this step"}
          </button>
          <button
            type="button"
            onClick={requestCancellation}
            disabled={busy || cancellationRequested || reason.trim().length < 8}
          >
            {cancellationRequested ? "Stop requested" : "Stop this story"}
          </button>
          {cancellationRequested && (
            <button type="button" onClick={acknowledgeCancellation} disabled={busy}>
              Confirm stop
            </button>
          )}
          {canGrantPauseOverride && globalPaused && selectionMode === "manual" && (
            <div className="production-pause-override">
              <strong>Let this story continue</strong>
              {pauseOverride?.productionId === productionId ? (
                <>
                  <p>
                    Active for this story through{" "}
                    {new Date(pauseOverride.expiresAt).toLocaleString("en-KE", {
                      timeZone: "Africa/Nairobi",
                    })}
                    . It applies to evidence and research only.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPauseOverride("revoke_pause_override")}
                    disabled={busy || reason.trim().length < 8}
                  >
                    Take permission back
                  </button>
                </>
              ) : pauseOverride ? (
                <p>Another story has this permission now.</p>
              ) : currentStage === "evidence" ? (
                <>
                  <p>
                    It can collect sources and do research for up to 30 minutes. Everything else
                    stays paused.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPauseOverride("grant_pause_override")}
                    disabled={busy || reason.trim().length < 8}
                  >
                    Allow this story to run
                  </button>
                </>
              ) : (
                <p>This is only possible before the first step starts.</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
