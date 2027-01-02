"use client";
import { useState } from "react";
import { editorialTextLimit } from "@/modules/production/editorial-voice";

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
    <form className="automation-card" onSubmit={save}>
      <h2>How stories should sound</h2>
      <label className="automation-field">
        <span>Your writing rules</span>
        <textarea
          rows={16}
          maxLength={editorialTextLimit}
          value={guidance}
          onChange={(e) => setGuidance(e.target.value)}
          placeholder="For example, explain technical terms on first use."
        />
      </label>
      <label className="automation-field">
        <span>Examples you like</span>
        <textarea
          rows={16}
          maxLength={editorialTextLimit}
          value={examples}
          onChange={(e) => setExamples(e.target.value)}
          placeholder="Add short examples you have permission to use."
        />
        <small>
          Examples only set the tone. Facts still come from sources, and you still approve every
          story.
        </small>
      </label>
      <button className="nr-button nr-button-primary" disabled={busy} type="submit">
        {busy ? "Saving…" : "Save"}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}
