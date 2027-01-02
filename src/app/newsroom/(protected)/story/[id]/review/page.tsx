import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentStaff } from "@/modules/newsroom/auth";
import { getNewsroomStory, getStaffById } from "@/modules/newsroom/store";
import { statusLabels } from "@/modules/newsroom/views";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import { storyBlocks } from "@/modules/newsroom/story";
import type { ArticleBlock } from "@/modules/publication/repository";
import { OwnerReviewActions } from "@/components/owner-review-actions";
import { CitationAuditPanel } from "@/components/citation-audit-panel";
import { getCurrentCitationAudit } from "@/modules/newsroom/citation-audit-store";
import { DeskHeader } from "@/components/newsroom-desk";
import { getProductionJobForStory } from "@/modules/production/store";
import { getProductionResearch } from "@/modules/production/research-agent";
import { getVisualPack } from "@/modules/production/visual-store";
import { getMediaPack } from "@/modules/production/media-store";
import { getEvidencePack } from "@/modules/production/evidence-store";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Owner review",
  robots: { index: false, follow: false },
};

function ReviewBlock({ block }: { block: ArticleBlock }) {
  if (block.kind === "heading")
    return block.level === 2 ? <h2>{block.text}</h2> : <h3>{block.text}</h3>;
  if (block.kind === "paragraph") return <p>{block.parts.map((part) => part.text).join("")}</p>;
  if (block.kind === "quote") return <blockquote>{block.text}</blockquote>;
  if (block.kind === "list") {
    const items = block.items.map((parts, index) => (
      <li key={index}>{parts.map((part) => part.text).join("")}</li>
    ));
    return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
  }
  if (block.kind === "callout")
    return (
      <aside>
        <strong>{block.label}</strong>
        <p>{block.parts.map((part) => part.text).join("")}</p>
      </aside>
    );
  if (block.kind === "youtube")
    return (
      <p>
        <a href={`https://www.youtube.com/watch?v=${block.videoId}`}>
          {block.title} · {block.attribution}
        </a>
      </p>
    );
  return (
    <figure>
      <a href={block.src} target="_blank" rel="noopener noreferrer">
        View attached media
      </a>
      <figcaption>
        {block.caption} · {block.credit}
      </figcaption>
    </figure>
  );
}

export default async function OwnerReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") notFound();
  const story = await getNewsroomStory((await params).id);
  if (!story) notFound();
  const issues = checkStoryQuality(story);
  const [citationAudit, productionJob] = await Promise.all([
    getCurrentCitationAudit(story.id),
    getProductionJobForStory(story.id),
  ]);
  const editorId = productionJob?.editorSignoff?.actorId;
  const [research, evidence, visual, media] = productionJob
    ? await Promise.all([
        getProductionResearch(productionJob.id),
        getEvidencePack(productionJob.id),
        getVisualPack(productionJob.id),
        getMediaPack(productionJob.id),
      ])
    : [null, null, null, null];
  const [editor, editorOutput] = await Promise.all([
    editorId ? getStaffById(editorId) : Promise.resolve(null),
    Promise.resolve(
      productionJob?.outputs.find(
        (output) => output.stage === "editorial_review" && output.reviewedBy === editorId,
      ) ?? null,
    ),
  ]);
  const signedOffCurrentRevision =
    Boolean(productionJob?.editorSignoff) &&
    productionJob?.editorSignoff?.storyRevision === story.revision &&
    productionJob.storyBinding?.revision === story.revision;
  const packetWarnings = issues.filter((issue) => !issue.blocking).length;
  const packetBlockers = issues.filter((issue) => issue.blocking).length;
  const importantClaims = story.claims.filter((claim) => claim.important);
  return (
    <main className="newsroom-shell owner-review-page desk-page">
      <DeskHeader
        title="Review story"
        description="Read the story, check the sources, then decide."
        actions={
          <Link className="nr-button" href={`/newsroom/story/${story.id}`}>
            Edit
          </Link>
        }
      />
      <section className="owner-review-packet" aria-label="Owner review packet summary">
        <div>
          <strong>Version {story.revision}</strong>
          <span>{statusLabels[story.status]}</span>
        </div>
        <div className="owner-packet-checks">
          {productionJob && (
            <span data-ready={signedOffCurrentRevision}>
              {signedOffCurrentRevision ? "✓" : "!"} Editor sign-off
            </span>
          )}
          <span data-ready={!packetBlockers}>
            {packetBlockers ? `${packetBlockers} to fix` : "✓ Nothing to fix"}
          </span>
          <span data-ready={!packetWarnings}>
            {packetWarnings
              ? `${packetWarnings} ${packetWarnings === 1 ? "warning" : "warnings"}`
              : "✓ No warnings"}
          </span>
          <span data-ready={Boolean(citationAudit && citationAudit.revision === story.revision)}>
            {citationAudit && citationAudit.revision === story.revision
              ? "✓ Sources checked"
              : "! Sources not checked"}
          </span>
        </div>
      </section>
      <div className="owner-review-layout">
        <article className="newsroom-panel owner-review-article">
          <h1>{story.headline}</h1>
          <p className="owner-review-standfirst">{story.standfirst}</p>
          <p className="newsroom-note">By {story.authorName}</p>
          <div className="owner-review-body">
            {storyBlocks(story).map((block) => (
              <ReviewBlock key={block.id} block={block} />
            ))}
          </div>
        </article>
        <aside className="owner-review-rail">
          {/* Daily and hand-written stories have no preparation job, so there is no sign-off to wait for. */}
          {(signedOffCurrentRevision || !productionJob) && (
            <OwnerReviewActions
              id={story.id}
              initialStatus={story.status}
              initialRevision={story.revision}
              publicationLive={process.env.PUBLICATION_LIVE === "true"}
            />
          )}
          {productionJob && (
            <section className="newsroom-panel owner-editor-signoff">
              <h2>
                {signedOffCurrentRevision
                  ? "Reviewed for your decision"
                  : "Editorial review is next"}
              </h2>
              {signedOffCurrentRevision ? (
                <>
                  <p>
                    Signed off by {editor?.name ?? "an editor"} for version {story.revision}.
                  </p>
                  {editorOutput?.reviewNote && <blockquote>{editorOutput.reviewNote}</blockquote>}
                  {editorOutput?.reviewDecisions?.length ? (
                    <details>
                      <summary>Warning decisions ({editorOutput.reviewDecisions.length})</summary>
                      <ul>
                        {editorOutput.reviewDecisions.map((decision) => (
                          <li key={decision.exceptionId}>
                            <strong>{decision.disposition.replaceAll("_", " ")}</strong> —{" "}
                            {decision.note}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p>No remaining warnings were recorded at editor sign-off.</p>
                  )}
                </>
              ) : (
                <p>
                  {productionJob?.stage === "citation"
                    ? "The citation review must be completed in the story preparation workspace before editor sign-off."
                    : "The current revision needs editor sign-off before an owner decision."}
                </p>
              )}
              <Link
                href={`/newsroom/production/${productionJob.id}${productionJob.stage === "citation" ? "#citation-desk" : productionJob.stage === "editorial_review" ? "#editorial-desk" : ""}`}
              >
                {signedOffCurrentRevision ? "View production record" : "Go to next review action"}
              </Link>
            </section>
          )}
          <CitationAuditPanel storyId={story.id} initialReport={citationAudit} />
          {research && (
            <section className="newsroom-panel owner-editor-signoff">
              <h2>Research and relevance</h2>
              <p>{research.editorialAngle.text}</p>
              <h3>Kenya and Africa</h3>
              <p>{research.kenyaAfricaImpact.text}</p>
              <p>Assessment · {research.kenyaAfricaImpact.status.replaceAll("_", " ")}</p>
              <h3>Evidence reviewed</h3>
              <ul>
                {evidence?.documents.map((document) => (
                  <li key={document.id}>
                    <a href={document.url} target="_blank" rel="noopener noreferrer">
                      {document.publisher} — {document.title}
                    </a>
                    <details>
                      <summary>Source extract</summary>
                      <p>{document.excerpt}</p>
                    </details>
                  </li>
                ))}
              </ul>
              <h3>Open questions</h3>
              {research.openQuestions.length ? (
                <ul>
                  {research.openQuestions.map((question, index) => (
                    <li key={index}>{question}</li>
                  ))}
                </ul>
              ) : (
                <p>No questions recorded.</p>
              )}
            </section>
          )}
          {productionJob && (visual || media) && (
            <section className="newsroom-panel owner-editor-signoff">
              <h2>Media and rights</h2>
              {visual?.decision === "conceptual_illustration" && visual.assetId && (
                <>
                  {/* Authenticated preview of the private editorial asset. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/newsroom/production/${productionJob.id}/visual/asset`}
                    alt="Private conceptual illustration for editorial review"
                    style={{ width: "100%", height: "auto", borderRadius: 2 }}
                  />
                  <p>Conceptual illustration · {visual.status.replaceAll("_", " ")}</p>
                  <p>{visual.reviewNote}</p>
                </>
              )}
              {media?.decision === "selected" && (
                <p>
                  Selected source:{" "}
                  {
                    media.candidates.find((item) => item.id === media.selectedCandidateId)
                      ?.publisher
                  }
                </p>
              )}
              {media?.decisionNote && <p>{media.decisionNote}</p>}
              {visual?.decision === "not_needed" && <p>{visual.rationale}</p>}
              <p>
                Cover decisions and publication rights must be checked against the current story.
              </p>
            </section>
          )}
          <section className="newsroom-panel">
            <h2>Before publishing</h2>
            {issues.length ? (
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`}>{issue.message}</li>
                ))}
              </ul>
            ) : (
              <p>Nothing to fix.</p>
            )}
          </section>
          <section className="newsroom-panel">
            <h2>Sources</h2>
            <ol>
              {story.sources.map((source) => (
                <li key={source.id}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.publisher} — {source.title}
                  </a>
                  <small>
                    {source.authority.replaceAll("_", " ")} · {source.accessState}
                  </small>
                </li>
              ))}
            </ol>
            {importantClaims.length > 0 && (
              <>
                <h2>Important claims</h2>
                <ul>
                  {importantClaims.map((claim) => (
                    <li key={claim.id}>
                      {claim.text}
                      <small>
                        {claim.status.replaceAll("_", " ")} · {claim.sourceIds.length} supporting
                        sources
                        {claim.confidence === undefined
                          ? ""
                          : ` · ${Math.round(claim.confidence * 100)}% confidence`}
                      </small>
                      {[
                        ...claim.sourceIds.map((sourceId) => ({
                          sourceId,
                          relation: "supports" as const,
                        })),
                        ...(claim.evidence ?? []),
                      ].map((evidence, index) => {
                        const source = story.sources.find((item) => item.id === evidence.sourceId);
                        return source ? (
                          <small key={`${evidence.sourceId}-${index}`}>
                            {evidence.relation}:{" "}
                            <a href={source.url} target="_blank" rel="noopener noreferrer">
                              {source.publisher} — {source.title}
                            </a>
                          </small>
                        ) : (
                          <small key={`${evidence.sourceId}-${index}`}>
                            Missing evidence source
                          </small>
                        );
                      })}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className="newsroom-panel">
            <h2>Cover picture</h2>
            {story.hero ? (
              <dl>
                <dt>Picture</dt>
                <dd>
                  <a
                    href={story.hero.originUrl ?? story.hero.src}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {story.hero.caption}
                  </a>
                </dd>
                <dt>Rights</dt>
                <dd>{story.hero.rightsStatus.replaceAll("_", " ")}</dd>
                <dt>Licence</dt>
                <dd>{story.hero.licence ?? "Not saved"}</dd>
                <dt>Creator</dt>
                <dd>{story.hero.creator ?? "Not saved"}</dd>
              </dl>
            ) : (
              <p>No cover picture.</p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
