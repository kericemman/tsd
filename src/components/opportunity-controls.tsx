"use client";

import { send, useAction } from "@/components/newsroom-action";

export function OpportunityForm() {
  const { busy, act } = useAction();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const deadline = String(form.get("deadlineAt") ?? "");
    const deadlineAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(deadline)
      ? new Date(`${deadline}:00+03:00`).toISOString()
      : "";
    const body = {
      title: form.get("title"),
      kind: form.get("kind"),
      officialUrl: form.get("officialUrl"),
      eligibility: form.get("eligibility"),
      location: form.get("location"),
      deadlineAt,
      fee: form.get("fee") || "Not stated",
      funding: form.get("funding") || "Not stated",
      notes: form.get("notes") || "",
    };
    void act(async () => {
      await send("/api/newsroom/opportunities", body);
      return { text: "Saved. Check the official page, then mark it checked.", reload: true };
    });
  }
  return (
    <form className="newsroom-fields newsroom-panel" onSubmit={submit}>
      <h2>Propose an opportunity</h2>
      <label>
        Title
        <input name="title" required minLength={8} />
      </label>
      <label>
        Type
        <select name="kind">
          <option value="grant">Grant</option>
          <option value="job">Job</option>
          <option value="fellowship">Fellowship</option>
          <option value="accelerator">Accelerator</option>
          <option value="competition">Competition</option>
          <option value="event">Event</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label>
        Official page
        <input name="officialUrl" type="url" required />
      </label>
      <label>
        Eligibility
        <textarea name="eligibility" required minLength={10} rows={3} />
      </label>
      <label>
        Location
        <input name="location" required />
      </label>
      <label>
        Deadline, Nairobi time
        <input name="deadlineAt" type="datetime-local" required />
      </label>
      <label>
        Fee
        <input name="fee" placeholder="Not stated" />
      </label>
      <label>
        Funding
        <input name="funding" placeholder="Not stated" />
      </label>
      <label>
        Notes
        <textarea name="notes" rows={3} />
      </label>
      <button type="submit" disabled={busy}>
        Save proposal
      </button>
    </form>
  );
}

export function VerifyOpportunity({ id }: { id: string }) {
  const { busy, act } = useAction();
  const verify = () =>
    void act(async () => {
      await send(`/api/newsroom/opportunities/${id}/verify`);
      return { text: "The official page is marked as checked.", reload: true };
    });
  return (
    <div>
      <button type="button" disabled={busy} onClick={verify}>
        Mark official page checked
      </button>
    </div>
  );
}
