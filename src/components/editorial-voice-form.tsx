"use client";
import { useState } from "react";
import { send, useAction } from "@/components/newsroom-action";
import { editorialTextLimit } from "@/modules/production/editorial-voice";

type Profile = { version: number; guidance: string; examples: string };
export function EditorialVoiceForm({ initial }: { initial: Profile }) {
  const [profile, setProfile] = useState(initial);
  const [guidance, setGuidance] = useState(initial.guidance);
  const [examples, setExamples] = useState(initial.examples);
  const { busy, act } = useAction();
  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act(async () => {
      const data = await send<{ profile: Profile }>(
        "/api/newsroom/editorial-profile",
        { expectedVersion: profile.version, guidance, examples },
        { method: "PATCH" },
      );
      setProfile(data.profile);
      return "Saved. New stories will follow these rules.";
    });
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
    </form>
  );
}
