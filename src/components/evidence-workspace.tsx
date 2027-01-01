"use client";

import { useState, type FormEvent } from "react";
import type { StaffRole } from "@/modules/newsroom/policy";
import { claimAssessment, evidenceReadiness } from "@/modules/production/evidence-review";
import type { EvidenceAction, EvidencePack } from "@/modules/production/evidence";
import type { ProductionJob } from "@/modules/production/workflow";

const errorMessages: Record<string, string> = {
  VERSION_CONFLICT: "This pack changed in another session. Refresh and try again.",
  EVIDENCE_NOT_READY: "Resolve the readiness items before sending this pack to research.",
  PASSAGE_NOT_IN_DOCUMENT: "Paste an exact passage from the saved source extract.",
  EVIDENCE_STAGE_UNAVAILABLE: "The evidence stage is no longer available for editing.",
  SOURCE_CHANGED: "A source changed. Refresh its snapshots before continuing.",
  DOCUMENT_IN_USE: "Remove this source's claim links, timeline entries, and relationships first.",
};

function value(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

export function EvidenceWorkspace({
  job,
  pack,
  role,
}: {
  job: ProductionJob;
  pack: EvidencePack | null;
  role: StaffRole;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const editable =
    job.stage === "evidence" && job.state === "running" && pack?.status === "collecting";
  const mayComplete = role === "super_admin" || role === "editor";
  const issues = pack ? evidenceReadiness(pack) : [];

  async function send(operation: "begin" | "update" | "complete", action?: EvidenceAction) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/production/${job.id}/evidence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, expectedVersion: pack?.version, action }),
      });
      const result = (await response.json()) as { code?: string };
      if (!response.ok)
        throw new Error(
          errorMessages[result.code ?? ""] ?? "The evidence change could not be saved.",
        );
      window.location.reload();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "The evidence change could not be saved.",
      );
      setBusy(false);
    }
  }

  function submit(createAction: (form: FormData) => EvidenceAction) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      try {
        const form = new FormData(event.currentTarget);
        void send("update", createAction(form));
      } catch {
        setMessage("Check the entered date and fields, then try again.");
      }
    };
  }

  return (
    <section className="evidence-workspace" aria-labelledby="evidence-title">
      <div className="evidence-workspace-heading">
        <div>
          <p className="eyebrow">EVIDENCE DESK</p>
          <h2 id="evidence-title">Source-backed evidence pack</h2>
          <p>
            Save exact extracts and connect every proposed fact to the document that contains it.
          </p>
        </div>
        <span className="lead-review-state">{pack?.status ?? "Not started"}</span>
      </div>
      {message && (
        <p role="alert" className="form-error evidence-error">
          {message}
        </p>
      )}
      {!pack ? (
        <div className="evidence-empty">
          <p>
            Starting captures the selected feed summaries as labelled excerpts. It does not treat
            them as verified reporting or fetch full articles.
          </p>
          {job.stage === "evidence" && ["queued", "running"].includes(job.state) && (
            <button type="button" disabled={busy} onClick={() => void send("begin")}>
              {busy ? "Starting…" : "Start evidence pack"}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="evidence-overview">
            <div>
              <strong>{pack.documents.length}</strong>
              <span>source extracts</span>
            </div>
            <div>
              <strong>{pack.claims.length}</strong>
              <span>proposed claims</span>
            </div>
            <div>
              <strong>{pack.timeline.length}</strong>
              <span>timeline entries</span>
            </div>
            <div>
              <strong>{issues.length}</strong>
              <span>readiness items</span>
            </div>
          </div>
          <div className="evidence-grid">
            <div className="evidence-main">
              <section className="newsroom-panel">
                <h3>Source documents</h3>
                <p className="newsroom-note">
                  Feed excerpts are collector summaries. Document extracts are passages added after
                  source review.
                </p>
                <div className="evidence-stack">
                  {pack.documents.map((document) => (
                    <article className="evidence-item" key={document.id}>
                      <div className="evidence-item-top">
                        <strong>{document.title}</strong>
                        <span>{document.kind.replaceAll("_", " ")}</span>
                      </div>
                      <p>{document.excerpt}</p>
                      <small>
                        {document.publisher} · {document.authority.replaceAll("_", " ")} ·{" "}
                        {document.locator} · retrieved{" "}
                        {new Date(document.retrievedAt).toLocaleString("en-KE", {
                          timeZone: "Africa/Nairobi",
                        })}
                      </small>
                      <a href={document.url} target="_blank" rel="noopener noreferrer">
                        Open exact source ↗
                      </a>
                      {editable && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void send("update", {
                              type: "remove_document",
                              documentId: document.id,
                            })
                          }
                        >
                          Remove extract
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              </section>
              <section className="newsroom-panel">
                <h3>Claims and evidence</h3>
                {pack.claims.length ? (
                  <div className="evidence-stack">
                    {pack.claims.map((claim) => (
                      <article className="evidence-item" key={claim.id}>
                        <div className="evidence-item-top">
                          <strong>{claim.text}</strong>
                          <span data-assessment={claimAssessment(claim)}>
                            {claimAssessment(claim)}
                          </span>
                        </div>
                        <small>{claim.important ? "Important claim" : "Context claim"}</small>
                        {claim.evidence.length ? (
                          <ul>
                            {claim.evidence.map((link) => {
                              const document = pack.documents.find(
                                (item) => item.id === link.documentId,
                              );
                              return (
                                <li key={link.id}>
                                  <strong>{link.relation}</strong> · “{link.passage}” ·{" "}
                                  {document ? (
                                    <a
                                      href={document.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      {document.publisher}
                                    </a>
                                  ) : (
                                    "Source"
                                  )}{" "}
                                  · {link.locator}
                                  {editable && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void send("update", {
                                          type: "unlink_claim",
                                          claimId: claim.id,
                                          evidenceId: link.id,
                                        })
                                      }
                                    >
                                      Remove link
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="newsroom-note">No source passage linked yet.</p>
                        )}
                        {editable && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void send("update", { type: "remove_claim", claimId: claim.id })
                            }
                          >
                            Remove claim
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="newsroom-note">No factual claims have been proposed yet.</p>
                )}
              </section>
            </div>
            <aside className="evidence-side">
              <section className="newsroom-panel">
                <h3>Event timeline</h3>
                {pack.timeline.length ? (
                  <ol className="evidence-timeline">
                    {pack.timeline.map((item) => (
                      <li key={item.id}>
                        <strong>{item.description}</strong>
                        <small>
                          {new Date(item.at).toLocaleString("en-KE", {
                            timeZone: "Africa/Nairobi",
                          })}{" "}
                          · {item.precision} · {item.documentIds.length} source(s)
                        </small>
                        {editable && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void send("update", { type: "remove_timeline", timelineId: item.id })
                            }
                          >
                            Remove event
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="newsroom-note">No source-backed event time yet.</p>
                )}
              </section>
              <section className="newsroom-panel">
                <h3>Source relationships</h3>
                {pack.relationships.length ? (
                  <ul className="evidence-relations">
                    {pack.relationships.map((item) => (
                      <li key={item.id}>
                        <strong>{item.relation.replaceAll("_", " ")}</strong> · {item.basis}
                        {editable && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void send("update", {
                                type: "remove_relationship",
                                relationshipId: item.id,
                              })
                            }
                          >
                            Remove assessment
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="newsroom-note">Independence has not been assessed.</p>
                )}
              </section>
              <section className="newsroom-panel evidence-readiness">
                <h3>Ready for research?</h3>
                {issues.length ? (
                  <ul>
                    {issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : (
                  <p>All evidence-stage requirements are met.</p>
                )}
                {editable && mayComplete && (
                  <button
                    type="button"
                    disabled={busy || issues.length > 0}
                    onClick={() => void send("complete")}
                  >
                    Complete evidence stage
                  </button>
                )}
                <p className="newsroom-note">
                  An editor closes this stage. It does not approve facts for publication.
                </p>
              </section>
            </aside>
          </div>
          {editable && (
            <div className="evidence-forms">
              <details className="newsroom-panel">
                <summary>Add source extract</summary>
                <form
                  onSubmit={submit((form) => ({
                    type: "add_document",
                    url: value(form, "url"),
                    title: value(form, "title"),
                    publisher: value(form, "publisher"),
                    authority: value(form, "authority") as
                      "primary" | "trusted_secondary" | "specialist_secondary",
                    excerpt: value(form, "excerpt"),
                    locator: value(form, "locator"),
                  }))}
                >
                  <label>
                    Document URL
                    <input name="url" type="url" required />
                  </label>
                  <label>
                    Title
                    <input name="title" required />
                  </label>
                  <label>
                    Publisher
                    <input name="publisher" required />
                  </label>
                  <label>
                    Authority
                    <select name="authority">
                      <option value="primary">Primary</option>
                      <option value="trusted_secondary">Trusted secondary</option>
                      <option value="specialist_secondary">Specialist secondary</option>
                    </select>
                  </label>
                  <label>
                    Exact passage
                    <textarea name="excerpt" rows={4} required />
                  </label>
                  <label>
                    Section, paragraph or page locator
                    <input name="locator" required />
                  </label>
                  <button type="submit" disabled={busy}>
                    Save extract
                  </button>
                </form>
              </details>
              <details className="newsroom-panel">
                <summary>Propose factual claim</summary>
                <form
                  onSubmit={submit((form) => ({
                    type: "add_claim",
                    text: value(form, "text"),
                    important: form.get("important") === "on",
                  }))}
                >
                  <label>
                    Exact factual claim
                    <textarea name="text" rows={3} required />
                  </label>
                  <label className="evidence-check">
                    <input name="important" type="checkbox" defaultChecked /> Important to the story
                  </label>
                  <button type="submit" disabled={busy}>
                    Add claim
                  </button>
                </form>
              </details>
              {pack.claims.length > 0 && pack.documents.length > 0 && (
                <details className="newsroom-panel">
                  <summary>Link claim to source passage</summary>
                  <form
                    onSubmit={submit((form) => ({
                      type: "link_claim",
                      claimId: value(form, "claimId"),
                      documentId: value(form, "documentId"),
                      relation: value(form, "relation") as "supports" | "contradicts" | "context",
                      passage: value(form, "passage"),
                      locator: value(form, "locator"),
                    }))}
                  >
                    <label>
                      Claim
                      <select name="claimId">
                        {pack.claims.map((claim) => (
                          <option key={claim.id} value={claim.id}>
                            {claim.text}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Source document
                      <select name="documentId">
                        {pack.documents.map((document) => (
                          <option key={document.id} value={document.id}>
                            {document.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Relation
                      <select name="relation">
                        <option value="supports">Supports</option>
                        <option value="contradicts">Contradicts</option>
                        <option value="context">Context only</option>
                      </select>
                    </label>
                    <label>
                      Exact words copied from the saved extract
                      <textarea name="passage" rows={3} required />
                    </label>
                    <label>
                      Passage locator
                      <input name="locator" required />
                    </label>
                    <button type="submit" disabled={busy}>
                      Link passage
                    </button>
                  </form>
                </details>
              )}
              {pack.documents.length > 0 && (
                <details className="newsroom-panel">
                  <summary>Add timeline event</summary>
                  <form
                    onSubmit={submit((form) => ({
                      type: "add_timeline",
                      at: new Date(value(form, "at")).toISOString(),
                      precision: value(form, "precision") as "exact" | "day" | "approximate",
                      description: value(form, "description"),
                      documentIds: [value(form, "documentId")],
                    }))}
                  >
                    <label>
                      Event time
                      <input name="at" type="datetime-local" required />
                    </label>
                    <label>
                      Precision
                      <select name="precision">
                        <option value="exact">Exact</option>
                        <option value="day">Day</option>
                        <option value="approximate">Approximate</option>
                      </select>
                    </label>
                    <label>
                      What happened
                      <input name="description" required />
                    </label>
                    <label>
                      Source document
                      <select name="documentId">
                        {pack.documents.map((document) => (
                          <option key={document.id} value={document.id}>
                            {document.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="submit" disabled={busy}>
                      Add event
                    </button>
                  </form>
                </details>
              )}
              {pack.documents.length > 1 && (
                <details className="newsroom-panel">
                  <summary>Assess source independence</summary>
                  <form
                    onSubmit={submit((form) => ({
                      type: "add_relationship",
                      firstDocumentId: value(form, "firstDocumentId"),
                      secondDocumentId: value(form, "secondDocumentId"),
                      relation: value(form, "relation") as
                        "independent" | "same_origin" | "derivative" | "unknown",
                      basis: value(form, "basis"),
                    }))}
                  >
                    <label>
                      First document
                      <select name="firstDocumentId">
                        {pack.documents.map((document) => (
                          <option key={document.id} value={document.id}>
                            {document.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Second document
                      <select name="secondDocumentId" defaultValue={pack.documents[1].id}>
                        {pack.documents.map((document) => (
                          <option key={document.id} value={document.id}>
                            {document.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Relationship
                      <select name="relation">
                        <option value="unknown">Unknown</option>
                        <option value="independent">Independent</option>
                        <option value="same_origin">Same origin</option>
                        <option value="derivative">Derivative</option>
                      </select>
                    </label>
                    <label>
                      Why?
                      <textarea name="basis" rows={2} required />
                    </label>
                    <button type="submit" disabled={busy}>
                      Save assessment
                    </button>
                  </form>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
