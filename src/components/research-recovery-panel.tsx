"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type {
  ResearchRecoveryAuthorization,
  ResearchRecoveryEvent,
} from "@/modules/production/recovery-contract";

export function ResearchRecoveryPanel({
  productionId,
  canAuthorize,
  authorization,
  events,
  eligible,
  eligibilityReason,
}: {
  productionId: string;
  canAuthorize: boolean;
  authorization: ResearchRecoveryAuthorization | null;
  events: ResearchRecoveryEvent[];
  eligible: boolean;
  eligibilityReason: string;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = authorization && ["authorized", "queued"].includes(authorization.status);

  async function submit(action: "authorize" | "execute" | "revoke") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${productionId}/recovery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "authorize"
            ? { action, reason }
            : action === "revoke"
              ? { action, authorizationId: authorization?.id, reason }
              : { action, authorizationId: authorization?.id },
        ),
      });
      const payload = (await response.json()) as { code?: string; ok?: boolean };
      if (!response.ok || !payload.ok) throw new Error(payload.code ?? "Recovery action failed");
      setReason("");
      setMessage(
        action === "authorize"
          ? "One-use authorization recorded. No provider request was sent."
          : action === "execute"
            ? "The authorized research attempt was queued."
            : "Authorization revoked.",
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not complete recovery action.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="production-execution-history" aria-labelledby="research-recovery-title">
      <div>
        <p className="eyebrow">EXCEPTIONAL RECOVERY · SUPER ADMIN</p>
        <h2 id="research-recovery-title">Research attempt recovery</h2>
        <p>
          Recovery is limited to one additional research attempt. Global automation remains paused.
        </p>
      </div>
      <div className="production-pause-override">
        <strong>
          {authorization
            ? `Authorization ${authorization.status}`
            : eligible
              ? "Eligible for review"
              : "Not eligible"}
        </strong>
        <p>
          {eligible && !active
            ? "A fresh one-use authorization can be requested. The previous authorization remains in the audit history."
            : authorization
              ? `Reason: ${authorization.reason} · Expires ${new Date(authorization.expiresAt).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}`
              : eligibilityReason}
        </p>
        {!eligible && !active && <p>Current eligibility {eligibilityReason}</p>}
        {authorization && (
          <p>
            Bound evidence v{authorization.evidenceRevision} ·{" "}
            {authorization.evidenceHash.slice(0, 12)}… · authorized by {authorization.authorizedBy}
            {authorization.queuedBy ? ` · execution submitted by ${authorization.queuedBy}` : ""}
          </p>
        )}
      </div>
      <p>
        Executing can make one AI provider request and may incur charges. It uses the configured
        input cap, up to 4,000 output tokens, existing application usage limits, and no SDK retries
        or model fallback.
      </p>
      <p>
        {eligible && !active
          ? "One new attempt can be authorized."
          : authorization
            ? `Remaining recovery executions: ${["authorized", "queued"].includes(authorization.status) ? "1" : "0"}.`
            : eligible
              ? "One recovery execution is available after authorization."
              : "No recovery execution is currently available."}
      </p>
      {canAuthorize && (
        <div className="production-control-actions">
          <label htmlFor="recovery-reason">Audit reason</label>
          <input
            id="recovery-reason"
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why one extra research attempt is justified"
          />
          {!active && (
            <button
              type="button"
              disabled={busy || !eligible || reason.trim().length < 12}
              onClick={() => void submit("authorize")}
            >
              {busy ? "Working…" : "Authorize one attempt"}
            </button>
          )}
          {authorization?.status === "authorized" && (
            <button type="button" disabled={busy} onClick={() => void submit("execute")}>
              Queue authorized research
            </button>
          )}
          {active && (
            <button
              type="button"
              disabled={busy || reason.trim().length < 12}
              onClick={() => void submit("revoke")}
            >
              Revoke authorization
            </button>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <details>
        <summary>Recovery audit timeline ({events.length})</summary>
        <ol>
          {events.map((event) => (
            <li key={event.id}>
              <strong>{event.action}</strong>
              <span>
                {event.reason} · {event.actorId}
              </span>
              <time dateTime={event.at}>
                {new Date(event.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
              </time>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
