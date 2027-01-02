"use client";

import { send, useAction } from "@/components/newsroom-action";
import type { CandidateRecord, SourceRecord } from "@/modules/collector/store";

export function SourceControls({ source }: { source: SourceRecord }) {
  const { busy, act } = useAction();
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void act(async () => {
            const status = source.status === "active" ? "paused" : "active";
            await send(`/api/newsroom/sources/${source.id}/status`, { status });
            return {
              text: status === "active" ? "The source is on." : "The source is paused.",
              reload: true,
            };
          })
        }
      >
        {source.status === "active" ? "Pause source" : "Activate source"}
      </button>
    </div>
  );
}

export function SourceForm() {
  const { busy, act } = useAction();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act(async () => {
      await send("/api/newsroom/sources", {
        name: form.get("name"),
        url: form.get("url"),
        homepage: form.get("homepage"),
        type: form.get("type"),
        region: form.get("region"),
        topics: String(form.get("topics") ?? "")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        authority: form.get("authority"),
        intervalMinutes: Number(form.get("intervalMinutes")),
        accessNotes: form.get("accessNotes") ?? "",
      });
      return { text: "The source was saved. Turn it on when you are ready.", reload: true };
    });
  }
  return (
    <form className="newsroom-fields newsroom-panel" onSubmit={submit}>
      <h2>Propose a source</h2>
      <label>
        Name
        <input name="name" required />
      </label>
      <label>
        Feed or page URL
        <input name="url" type="url" required />
      </label>
      <label>
        Homepage
        <input name="homepage" type="url" required />
      </label>
      <div className="newsroom-field-row">
        <label>
          Type
          <select name="type">
            <option value="rss">RSS</option>
            <option value="atom">Atom</option>
            <option value="manual">Manual URL</option>
          </select>
        </label>
        <label>
          Authority
          <select name="authority">
            <option value="primary">Primary</option>
            <option value="trusted_secondary">Trusted secondary</option>
            <option value="specialist_secondary">Specialist secondary</option>
          </select>
        </label>
      </div>
      <label>
        Region
        <input name="region" defaultValue="Global" required />
      </label>
      <label>
        Topics, comma separated
        <input name="topics" />
      </label>
      <label>
        Fetch interval, minutes
        <input
          name="intervalMinutes"
          type="number"
          min="15"
          max="10080"
          defaultValue="120"
          required
        />
      </label>
      <label>
        Access and robots notes
        <textarea name="accessNotes" rows={3} />
      </label>
      <button type="submit" disabled={busy}>
        Save proposal
      </button>
    </form>
  );
}

export function CandidateControls({
  candidate,
  canReject,
}: {
  candidate: CandidateRecord;
  canReject: boolean;
}) {
  const { busy, act } = useAction();
  const change = (status: CandidateRecord["status"], text: string) =>
    void act(async () => {
      await send(`/api/newsroom/candidates/${candidate.id}/status`, {
        expectedStatus: candidate.status,
        status,
      });
      return { text, reload: true };
    });
  const classify = () =>
    void act(async () => {
      await send(`/api/newsroom/candidates/${candidate.id}/classify`, {});
      return { text: "AI looked at this topic.", reload: true };
    });
  return (
    <div className="newsroom-actions">
      <button type="button" disabled={busy} onClick={classify}>
        AI triage
      </button>
      {candidate.status === "new" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => change("triaged", "Marked as reviewed.")}
        >
          Triage
        </button>
      )}
      {["new", "triaged"].includes(candidate.status) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => change("researching", "Moved to research.")}
        >
          Research
        </button>
      )}
      {canReject && ["new", "triaged", "researching"].includes(candidate.status) && (
        <>
          <button type="button" disabled={busy} onClick={() => change("ignored", "Ignored.")}>
            Ignore
          </button>
          <button type="button" disabled={busy} onClick={() => change("rejected", "Rejected.")}>
            Reject
          </button>
        </>
      )}
    </div>
  );
}

export function ManualCandidateForm({ sources }: { sources: SourceRecord[] }) {
  const { busy, act } = useAction();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act(async () => {
      await send("/api/newsroom/candidates/manual", {
        sourceId: form.get("sourceId"),
        url: form.get("url"),
        title: form.get("title"),
      });
      return { text: "The topic was added.", reload: true };
    });
  }
  if (!sources.length) return null;
  return (
    <form className="newsroom-fields newsroom-panel" onSubmit={submit}>
      <h2>Add a manual lead</h2>
      <label>
        Approved source
        <select name="sourceId">
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Official URL
        <input name="url" type="url" required />
      </label>
      <label>
        Source headline
        <input name="title" required minLength={5} />
      </label>
      <button type="submit" disabled={busy}>
        Add to incoming
      </button>
    </form>
  );
}
