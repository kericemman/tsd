"use client";
import { useState } from "react";

type Profile = { version: number; guidance: string; examples: string };
export function EditorialVoiceForm({ initial }: { initial: Profile }) {
  const [profile, setProfile] = useState(initial);
  const [guidance, setGuidance] = useState(initial.guidance);
  const [examples, setExamples] = useState(initial.examples);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/newsroom/editorial-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: profile.version, guidance, examples }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(
          data.code === "VERSION_CONFLICT"
            ? "Settings changed. Reload before saving."
            : "Could not save guidance.",
        );
      setProfile(data.profile);
      setMessage("Editorial guidance saved for future drafts.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="automation-card editorial-voice-form" onSubmit={save}>
      <h2>House style guidance</h2>
      <label className="automation-field">
        <span>Additional writing guidance</span>
        <textarea
          rows={6}
          maxLength={4000}
          value={guidance}
          onChange={(e) => setGuidance(e.target.value)}
          placeholder="For example, explain technical terms on first use."
        />
      </label>
      <label className="automation-field">
        <span>Approved style examples</span>
        <textarea
          rows={6}
          maxLength={4000}
          value={examples}
          onChange={(e) => setExamples(e.target.value)}
          placeholder="Add short examples you have permission to use."
        />
        <small>Examples guide tone only. Source evidence and human review remain required.</small>
      </label>
      <button className="studio-new-story" disabled={busy} type="submit">
        {busy ? "Saving…" : "Save guidance"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
