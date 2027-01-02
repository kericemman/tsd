"use client";

import { useState } from "react";
import { send, useAction } from "@/components/newsroom-action";
import type { MediaPack } from "@/modules/production/media";
import type { ProductionJob } from "@/modules/production/workflow";

export function MediaDiscoveryWorkspace({
  job,
  initialPack,
  canReview,
}: {
  job: ProductionJob;
  initialPack: MediaPack | null;
  canReview: boolean;
}) {
  const [pack, setPack] = useState(initialPack);
  const { busy, act } = useAction();
  const [credit, setCredit] = useState("");
  const [permissionBasis, setPermissionBasis] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [noCoverNote, setNoCoverNote] = useState("");
  const active = job.stage === "media_discovery" && job.state === "queued";

  const perform = (input: Record<string, unknown>) =>
    void act(async () => {
      const result = await send<{ pack: MediaPack }>(
        `/api/newsroom/production/${job.id}/media`,
        input,
      );
      setPack(result.pack);
      if (input.type === "complete") return { text: "This step is finished.", reload: true };
      return input.type === "discover"
        ? "The official pages were checked. Look at each picture before you use it."
        : "Saved.";
    });

  return (
    <section className="newsroom-panel media-discovery-workspace" aria-label="Media discovery">
      <h2>Choose a cover with clear rights</h2>
      <p>
        Find images declared by official source pages. A metadata match is a lead, not a licence.
        Check the image’s context and permission before approving it.
      </p>
      {active && (
        <button type="button" disabled={busy} onClick={() => perform({ type: "discover" })}>
          Discover from official pages
        </button>
      )}
      {pack?.candidates.length ? (
        <div className="media-candidate-grid">
          {pack.candidates.map((candidate) => (
            <article className="media-candidate" key={candidate.id}>
              <a
                className="media-candidate-preview"
                href={candidate.imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Inspect candidate image for ${candidate.title}`}
              >
                {/* Remote images are previews only; no asset is copied or approved here. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={candidate.imageUrl}
                  alt={`Candidate cover from ${candidate.publisher}`}
                  loading="lazy"
                />
              </a>
              <h3>{candidate.title}</h3>
              <p>
                {candidate.publisher} · {candidate.rightsStatus}
              </p>
              <p>
                <a href={candidate.originUrl} target="_blank" rel="noopener noreferrer">
                  Official source page
                </a>
              </p>
              <p className="newsroom-note">
                Preview only · verify context and permission before use.
              </p>
              {candidate.permissionBasis && <p>Permission: {candidate.permissionBasis}</p>}
              {candidate.credit && <p>Credit: {candidate.credit}</p>}
              {pack.selectedCandidateId === candidate.id && <strong>Selected cover</strong>}
              {active && canReview && (
                <div className="media-review-form">
                  <label>
                    Credit line
                    <input value={credit} onChange={(event) => setCredit(event.target.value)} />
                  </label>
                  <label>
                    Licence or permission basis
                    <input
                      value={permissionBasis}
                      onChange={(event) => setPermissionBasis(event.target.value)}
                    />
                  </label>
                  <label>
                    Review note
                    <textarea
                      value={reviewNote}
                      onChange={(event) => setReviewNote(event.target.value)}
                      rows={2}
                    />
                  </label>
                  <div className="media-review-actions">
                    <button
                      type="button"
                      disabled={busy || !credit.trim() || permissionBasis.trim().length < 10}
                      onClick={() =>
                        perform({
                          type: "review",
                          candidateId: candidate.id,
                          rightsStatus: "approved",
                          credit,
                          permissionBasis,
                          reviewNote,
                          select: true,
                        })
                      }
                    >
                      Approve & select
                    </button>
                    <button
                      type="button"
                      disabled={busy || reviewNote.trim().length < 10}
                      onClick={() =>
                        perform({
                          type: "review",
                          candidateId: candidate.id,
                          rightsStatus: "rejected",
                          credit: "",
                          permissionBasis: "",
                          reviewNote,
                          select: false,
                        })
                      }
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p>
          No candidate images saved. If official pages provide none, record the reason and continue
          without a cover.
        </p>
      )}
      {active &&
        canReview &&
        pack &&
        !pack.selectedCandidateId &&
        pack.candidates.every((candidate) => candidate.rightsStatus === "rejected") && (
          <div className="media-review-form">
            <label>
              Why no suitable cover is available
              <textarea
                value={noCoverNote}
                onChange={(event) => setNoCoverNote(event.target.value)}
                rows={2}
                maxLength={500}
              />
            </label>
            <button
              type="button"
              disabled={busy || noCoverNote.trim().length < 10}
              onClick={() => perform({ type: "no_cover", note: noCoverNote })}
            >
              Record no suitable cover
            </button>
          </div>
        )}
      {pack?.decision === "no_suitable_media" && <p>No cover selected: {pack.decisionNote}</p>}
      {active &&
        canReview &&
        (pack?.selectedCandidateId || pack?.decision === "no_suitable_media") && (
          <button type="button" disabled={busy} onClick={() => perform({ type: "complete" })}>
            Complete media discovery
          </button>
        )}
    </section>
  );
}
