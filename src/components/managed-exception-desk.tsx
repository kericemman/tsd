"use client";

import Link from "next/link";
import { useState } from "react";
import type { StaffActor } from "@/modules/newsroom/policy";
import type { ProductionJob } from "@/modules/production/workflow";
import type { ProductionStageExecution } from "@/modules/production/execution";
import type {
  ManagedException,
  ManagedExceptionHistory,
} from "@/modules/production/managed-exceptions";

type StaffOption = Pick<StaffActor, "id" | "name" | "role" | "active"> & { email: string };
type ManagedRow = {
  exception: ManagedException;
  job: ProductionJob;
  execution?: ProductionStageExecution;
  history: ManagedExceptionHistory[];
};

export function ManagedExceptionDesk({
  rows,
  staff,
  canManage,
}: {
  rows: ManagedRow[];
  staff: StaffOption[];
  canManage: boolean;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [assignees, setAssignees] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function act(row: ManagedRow, action: object) {
    setBusy(row.exception.key);
    setMessages((current) => ({ ...current, [row.exception.key]: "" }));
    try {
      const response = await fetch(
        `/api/newsroom/production/${row.job.id}/exceptions/${row.exception.key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? "EXCEPTION_ACTION_FAILED");
      window.location.reload();
    } catch (error) {
      setMessages((current) => ({
        ...current,
        [row.exception.key]: error instanceof Error ? error.message : "Could not save the update.",
      }));
      setBusy(null);
    }
  }

  if (!rows.length)
    return <p className="production-operations-clear">No production exceptions need attention.</p>;

  return (
    <div className="managed-exception-list">
      {rows.map((row) => {
        const note = notes[row.exception.key] ?? "";
        const assigned = assignees[row.exception.key] ?? row.exception.assigneeId ?? "";
        const canRetry = Boolean(
          (row.execution?.retryEligible ||
            (row.execution?.status === "blocked" &&
              row.execution.errorCode === "WORKER_INTERRUPTED" &&
              !row.execution.providerStartedAt)) &&
          row.exception.kind !== "uncertain",
        );
        const outcomeLabel =
          row.execution?.providerRequestId && row.exception.kind === "uncertain"
            ? "provider responded · output invalid"
            : row.exception.kind;
        const isBusy = busy === row.exception.key;
        return (
          <article className="managed-exception" key={row.exception.key}>
            <header className="managed-exception-heading">
              <div>
                <span className="studio-status" data-state={row.exception.status}>
                  {row.exception.status.replaceAll("_", " ")}
                </span>
                <h3>{row.job.sourceSnapshots[0]?.title ?? "Selected story"}</h3>
                <p>
                  {row.exception.stage.replaceAll("_", " ")} · {outcomeLabel} · {row.exception.code}
                </p>
              </div>
              <Link href={`/newsroom/production/${row.job.id}`}>Open timeline →</Link>
            </header>
            <p className="managed-exception-detail">
              {row.execution?.providerRequestId && row.execution.detail
                ? row.execution.detail
                : row.exception.detail}
            </p>
            <p className="managed-exception-assignee">
              Assigned to:{" "}
              {staff.find((member) => member.id === row.exception.assigneeId)?.name ?? "Unassigned"}
            </p>
            {canManage && row.exception.status !== "resolved" && (
              <div className="managed-exception-controls">
                <label>
                  Assign to
                  <select
                    value={assigned}
                    onChange={(event) =>
                      setAssignees((current) => ({
                        ...current,
                        [row.exception.key]: event.target.value,
                      }))
                    }
                  >
                    <option value="">Choose a staff member</option>
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} · {member.role.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={isBusy || !assigned}
                  onClick={() => void act(row, { action: "assign", assigneeId: assigned })}
                >
                  Assign / reassign
                </button>
                <label className="managed-exception-note">
                  Investigation note or requested action
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(event) =>
                      setNotes((current) => ({
                        ...current,
                        [row.exception.key]: event.target.value,
                      }))
                    }
                    placeholder="Record what was checked, what needs correction, or what evidence is missing."
                  />
                </label>
                <div className="managed-exception-actions">
                  <button
                    type="button"
                    disabled={isBusy || note.trim().length < 10}
                    onClick={() => void act(row, { action: "note", reason: note })}
                  >
                    Add note
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || note.trim().length < 10}
                    onClick={() => void act(row, { action: "request_correction", reason: note })}
                  >
                    Request correction
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || note.trim().length < 10}
                    onClick={() => void act(row, { action: "request_evidence", reason: note })}
                  >
                    Request evidence
                  </button>
                  {canRetry && (
                    <button
                      type="button"
                      disabled={isBusy || note.trim().length < 10}
                      onClick={() => void act(row, { action: "retry", reason: note })}
                    >
                      Retry eligible stage
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy || note.trim().length < 12}
                    onClick={() => void act(row, { action: "resolve", reason: note })}
                  >
                    Resolve with reason
                  </button>
                </div>
                {messages[row.exception.key] && (
                  <p role="alert" className="form-error">
                    {messages[row.exception.key]}
                  </p>
                )}
              </div>
            )}
            {canManage && row.exception.status === "resolved" && (
              <div className="managed-exception-actions">
                <label className="managed-exception-note">
                  Reopen reason
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(event) =>
                      setNotes((current) => ({
                        ...current,
                        [row.exception.key]: event.target.value,
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={isBusy || note.trim().length < 12}
                  onClick={() => void act(row, { action: "reopen", reason: note })}
                >
                  Reopen exception
                </button>
              </div>
            )}
            <details className="managed-exception-history">
              <summary>Resolution and investigation history ({row.history.length})</summary>
              {row.history.length ? (
                <ol>
                  {row.history.map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.action.replaceAll("_", " ")}</strong>
                      <span>
                        {entry.previousStatus.replaceAll("_", " ")} →{" "}
                        {entry.updatedStatus.replaceAll("_", " ")}
                      </span>
                      {(entry.previousAssigneeId || entry.assigneeId) && (
                        <span>
                          {entry.previousAssigneeId
                            ? (staff.find((member) => member.id === entry.previousAssigneeId)
                                ?.name ?? entry.previousAssigneeId)
                            : "Unassigned"}{" "}
                          →{" "}
                          {entry.assigneeId
                            ? (staff.find((member) => member.id === entry.assigneeId)?.name ??
                              entry.assigneeId)
                            : "Unassigned"}
                        </span>
                      )}
                      {entry.reason && <p>{entry.reason}</p>}
                      {entry.artifactRefs.length > 0 && (
                        <span>Artifacts: {entry.artifactRefs.join(", ")}</span>
                      )}
                      <time dateTime={entry.at}>
                        {new Date(entry.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                      </time>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>No investigation actions recorded yet.</p>
              )}
            </details>
          </article>
        );
      })}
    </div>
  );
}
