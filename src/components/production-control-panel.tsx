"use client";

import { useState } from "react";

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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function toggle() {
    if (!canControl || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paused: !paused, reason }),
      });
      const result = (await response.json()) as { paused?: boolean; code?: string };
      if (!response.ok || typeof result.paused !== "boolean")
        throw new Error(result.code ?? "Update failed");
      setPaused(result.paused);
      setMessage(
        result.paused
          ? "Production paused."
          : "Production resumed. New work will still check current safeguards.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update production control.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStage() {
    if (!canControl || busy) return;
    setBusy(true);
    setMessage("");
    const nextPaused = !pausedStages.includes(currentStage);
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: currentStage, paused: nextPaused, reason }),
      });
      const result = (await response.json()) as { pausedStages?: string[]; code?: string };
      if (!response.ok || !Array.isArray(result.pausedStages))
        throw new Error(result.code ?? "Update failed");
      setPausedStages(result.pausedStages);
      setMessage(nextPaused ? "Current stage paused." : "Current stage resumed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update stage control.");
    } finally {
      setBusy(false);
    }
  }

  async function requestCancellation() {
    if (!canControl || busy || cancellationRequested) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: reason }),
      });
      const result = (await response.json()) as {
        cancellationRequest?: { status?: string };
        code?: string;
      };
      if (!response.ok || result.cancellationRequest?.status !== "requested")
        throw new Error(result.code ?? "Cancellation request failed");
      setCancellationRequested(true);
      setMessage("Cancellation requested. A running provider operation may need review.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not request cancellation.");
    } finally {
      setBusy(false);
    }
  }

  async function acknowledgeCancellation() {
    if (!canControl || busy || !cancellationRequested) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acknowledge: true }),
      });
      const result = (await response.json()) as { state?: string; code?: string };
      if (!response.ok || result.state !== "cancelled")
        throw new Error(result.code ?? "Cancellation could not be acknowledged");
      setCancellationRequested(false);
      setMessage("Cancellation acknowledged. The workflow is stopped.");
      window.location.reload();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Cancellation could not be acknowledged.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function setPauseOverride(operation: "grant_pause_override" | "revoke_pause_override") {
    if (!canGrantPauseOverride || busy || reason.trim().length < 8) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, reason }),
      });
      const result = (await response.json()) as { automationOverride?: unknown; code?: string };
      if (!response.ok) throw new Error(result.code ?? "Pause override update failed");
      setMessage(
        operation === "grant_pause_override"
          ? "Single-story override granted. Global automation remains paused."
          : "Single-story override revoked.",
      );
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the pause override.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="production-control-panel" aria-labelledby="production-control-title">
      <div>
        <p className="eyebrow">WORKFLOW CONTROL</p>
        <h2 id="production-control-title">
          {globalPaused
            ? "Global automation is paused"
            : paused
              ? "Production is paused"
              : "Production can continue"}
        </h2>
        <p>
          {globalPaused
            ? "Only a super admin can allow one manually selected story to continue. Other work remains paused."
            : paused
              ? reason || "An editor paused this story."
              : "Pause this story if it needs a closer look."}
        </p>
      </div>
      {canControl && (
        <div className="production-control-actions">
          <label>
            <span>Reason for pause or resume</span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={300}
              minLength={8}
            />
          </label>
          <button type="button" onClick={toggle} disabled={busy || reason.trim().length < 8}>
            {busy ? "Saving…" : paused ? "Resume production" : "Pause production"}
          </button>
          <button type="button" onClick={toggleStage} disabled={busy || reason.trim().length < 8}>
            {pausedStages.includes(currentStage) ? "Resume this stage" : "Pause this stage"}
          </button>
          <button
            type="button"
            onClick={requestCancellation}
            disabled={busy || cancellationRequested || reason.trim().length < 8}
          >
            {cancellationRequested ? "Cancellation requested" : "Request cancellation"}
          </button>
          {cancellationRequested && (
            <button type="button" onClick={acknowledgeCancellation} disabled={busy}>
              Acknowledge cancellation
            </button>
          )}
          {canGrantPauseOverride && globalPaused && selectionMode === "manual" && (
            <div className="production-pause-override">
              <strong>Single-story pause override</strong>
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
                    Revoke story override
                  </button>
                </>
              ) : pauseOverride ? (
                <p>Another story currently holds the single active override.</p>
              ) : currentStage === "evidence" ? (
                <>
                  <p>
                    Allow this manually selected story through evidence and research for up to 30
                    minutes. The global pause stays on.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPauseOverride("grant_pause_override")}
                    disabled={busy || reason.trim().length < 8}
                  >
                    {busy ? "Saving…" : "Allow this story to run"}
                  </button>
                </>
              ) : (
                <p>A story override can only be granted before its evidence stage starts.</p>
              )}
            </div>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </section>
  );
}
