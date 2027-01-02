"use client";

import { send, useAction } from "@/components/newsroom-action";

export function EntityForm() {
  const { busy, act } = useAction();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      kind: form.get("kind"),
      name: form.get("name"),
      aliases: String(form.get("aliases") ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      officialUrl: form.get("officialUrl") || undefined,
      provenanceUrl: form.get("provenanceUrl"),
      notes: form.get("notes") ?? "",
    };
    void act(async () => {
      await send("/api/newsroom/entities", body);
      return { text: "Saved. Check it, then mark it verified.", reload: true };
    });
  }
  return (
    <form className="newsroom-fields newsroom-panel" onSubmit={submit}>
      <h2>Propose an entity</h2>
      <label>
        Type
        <select name="kind">
          <option value="company">Company</option>
          <option value="person">Person</option>
          <option value="product">Product</option>
          <option value="technology">Technology</option>
          <option value="organization">Organization</option>
          <option value="regulator">Regulator</option>
          <option value="country">Country</option>
          <option value="industry">Industry</option>
        </select>
      </label>
      <label>
        Name
        <input name="name" required minLength={2} />
      </label>
      <label>
        Aliases, comma separated
        <input name="aliases" />
      </label>
      <label>
        Official website, if known
        <input name="officialUrl" type="url" />
      </label>
      <label>
        Provenance URL
        <input name="provenanceUrl" type="url" required />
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

export function VerifyEntity({ id }: { id: string }) {
  const { busy, act } = useAction();
  const verify = () =>
    void act(async () => {
      await send(`/api/newsroom/entities/${id}/verify`);
      return { text: "Marked as verified.", reload: true };
    });
  return (
    <div>
      <button type="button" disabled={busy} onClick={verify}>
        Mark verified
      </button>
    </div>
  );
}
