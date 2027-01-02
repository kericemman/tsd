"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { notify, send, useAction } from "@/components/newsroom-action";
import { TsdMediaImage } from "./tsd-media-image";
import { TsdYoutube } from "./tsd-youtube";
import { categories } from "@/modules/publication/categories";
import type { StaffRole } from "@/modules/newsroom/policy";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import { blockPreview } from "@/modules/newsroom/editor-preview";
import { moveCitations } from "@/modules/newsroom/editor-citations";
import { slugFromHeadline } from "@/modules/newsroom/slug";
import { statusLabels } from "@/modules/newsroom/views";
import { whyItMattersHeading } from "@/modules/publication/story-headings";
import { EditorToolbar } from "./editor-toolbar";
import { NewsroomHeroMedia } from "./newsroom-hero-media";
import type { EditorDocument, StoryInput, StoryRecord } from "@/modules/newsroom/story";
import { brand } from "@/modules/domain/brand";

type AuditItem = { action: string; at: string; reason?: string };
type Props = { story?: StoryRecord; actorRole: StaffRole; history?: AuditItem[] };
const emptyDocument: EditorDocument = {
  type: "doc",
  content: [{ type: "paragraph", content: [] }],
};

function initialInput(story?: StoryRecord): StoryInput {
  return story
    ? {
        slug: story.slug,
        headline: story.headline,
        standfirst: story.standfirst,
        type: story.type,
        category: story.category,
        authorName: story.authorName,
        document: story.document,
        sources: story.sources,
        citations: story.citations,
        claims: story.claims,
        riskLevel: story.riskLevel,
        hero: story.hero,
      }
    : {
        slug: "",
        headline: "",
        standfirst: "",
        type: "news",
        category: "ai",
        authorName: brand.byline,
        document: emptyDocument,
        sources: [],
        citations: [],
        claims: [],
        riskLevel: "standard",
      };
}

export function NewsroomEditor({ story, actorRole, history = [] }: Props) {
  const [form, setForm] = useState<StoryInput>(() => initialInput(story));
  const [slugCustomized, setSlugCustomized] = useState(Boolean(story));
  const [revision, setRevision] = useState(story?.revision ?? 0);
  const [status, setStatus] = useState(story?.status ?? "draft");
  const [saving, setSaving] = useState(false);
  const { busy: acting, act } = useAction();
  const busy = saving || acting;
  const [sourcePublisher, setSourcePublisher] = useState("");
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceAuthority, setSourceAuthority] =
    useState<StoryInput["sources"][number]["authority"]>("primary");
  const [claimText, setClaimText] = useState("");
  const [reason, setReason] = useState("");
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [reviewLink, setReviewLink] = useState("");
  const inFlight = useRef(false);
  const revisionRef = useRef(revision);
  const newId = useRef("");
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initialInput(story)));
  const hasUnsavedChanges = JSON.stringify(form) !== savedSnapshot;
  const canWrite =
    (["super_admin", "editor", "writer"].includes(actorRole) &&
      ["draft", "researching", "editorial_review", "ready_for_review"].includes(status)) ||
    (actorRole === "super_admin" && ["published", "updated"].includes(status));
  const editor = useEditor({
    extensions: [
      TsdMediaImage,
      TsdYoutube,
      StarterKit.configure({
        heading: { levels: [2, 3] },
        codeBlock: false,
        horizontalRule: false,
        hardBreak: false,
        code: false,
        link: {
          openOnClick: false,
          autolink: false,
          isAllowedUri: (url) => /^https?:\/\//i.test(url),
        },
        strike: {},
        underline: {},
      }),
    ],
    content: form.document,
    immediatelyRender: false,
    editable: canWrite,
    onUpdate: ({ editor, transaction, appendedTransactions }) =>
      setForm((previous) => ({
        ...previous,
        document: editor.getJSON() as EditorDocument,
        // Sources are tied to a paragraph by its position, so they follow it when text moves.
        citations: moveCitations(previous.citations, [transaction, ...appendedTransactions]),
      })),
  });

  useEffect(() => {
    editor?.setEditable(canWrite);
  }, [editor, canWrite]);

  const update = <K extends keyof StoryInput>(key: K, value: StoryInput[K]) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  function updateHeadline(headline: string) {
    setForm((previous) => ({
      ...previous,
      headline,
      slug: slugCustomized ? previous.slug : slugFromHeadline(headline),
    }));
  }
  /** Saves and returns the new version. The caller tells the person when it does not work. */
  async function save(input = form): Promise<number> {
    if (inFlight.current)
      throw new Error("A save is still running. Wait a moment, then try again.");
    const snapshot = JSON.stringify(input);
    if (story && snapshot === savedSnapshot) return revisionRef.current;
    inFlight.current = true;
    setSaving(true);
    try {
      const result = await send<{ story: StoryRecord }>(
        story ? `/api/newsroom/stories/${story.id}` : "/api/newsroom/stories",
        story ? { expectedRevision: revisionRef.current, input } : input,
        { method: story ? "PUT" : "POST" },
      );
      moved(result.story);
      setSavedSnapshot(snapshot);
      if (!story) newId.current = result.story.id;
      return result.story.revision;
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  function moved(next: StoryRecord) {
    revisionRef.current = next.revision;
    setRevision(next.revision);
    setStatus(next.status);
  }
  const saveNow = () =>
    void act(async () => {
      await save();
      return story
        ? "Your changes are saved."
        : { text: "The draft is saved.", go: `/newsroom/story/${newId.current}` };
    });

  useEffect(() => {
    if (
      !story ||
      !hasUnsavedChanges ||
      !["draft", "researching", "editorial_review", "ready_for_review"].includes(status)
    )
      return;
    const timer = window.setTimeout(() => {
      // Saving by itself stays quiet when it works; the line at the top shows it.
      save(form).catch((error: Error) =>
        notify("error", `Not saved yet. ${error.message} Your text is still on this page.`),
      );
    }, 2500);
    return () => window.clearTimeout(timer);
    // Autosave follows the current form snapshot; save itself is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, story?.id, status, savedSnapshot]);

  const transition = (to: string) =>
    void act(async () => {
      const expectedRevision = [
        "draft",
        "researching",
        "editorial_review",
        "ready_for_review",
      ].includes(status)
        ? await save()
        : revisionRef.current;
      const result = await send<{ story: StoryRecord }>(
        `/api/newsroom/stories/${story!.id}/transition`,
        { expectedRevision, to, reason: reason.trim() || undefined },
        {
          problems: {
            QUALITY_GATE: "Fix the points under “Before publishing” first, then try again.",
          },
        },
      );
      moved(result.story);
      return result.story.status === "published"
        ? "The story is published. Readers can see it now."
        : `This story is now: ${statusLabels[result.story.status]}.`;
    });

  const schedule = () =>
    void act(async () => {
      const result = await send<{ story: StoryRecord }>(
        `/api/newsroom/stories/${story!.id}/schedule`,
        {
          expectedRevision: revisionRef.current,
          scheduledAt: new Date(scheduleLocal).toISOString(),
        },
      );
      moved(result.story);
      return "The time is saved. You still press Publish yourself when it comes.";
    });

  const createReviewLink = () =>
    void act(async () => {
      const result = await send<{ url: string }>(
        `/api/newsroom/stories/${story!.id}/review-link`,
        undefined,
        { problems: { REVIEW_LINK_UNAVAILABLE: "Private links are not set up on the server." } },
      );
      setReviewLink(result.url);
      return "The link is ready. It works once, for 30 minutes.";
    });

  function publishCorrection() {
    if (reason.trim().length < 10) {
      notify("error", "Say what you corrected, in at least 10 letters.");
      return;
    }
    void act(async () => {
      const snapshot = JSON.stringify(form);
      const result = await send<{ story: StoryRecord }>(
        `/api/newsroom/stories/${story!.id}/correction`,
        { expectedRevision: revisionRef.current, input: form, note: reason.trim() },
      );
      moved(result.story);
      setSavedSnapshot(snapshot);
      setReason("");
      return "The correction is published. Readers see your note.";
    });
  }

  const qualityIssues = story ? checkStoryQuality({ ...story, ...form }) : [];
  const citableBlocks = form.document.content
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => node.type !== "heading" && node.type !== "image");

  const live = ["published", "updated"].includes(status);
  const waitingForOwner = ["ready_for_review", "owner_review"].includes(status);
  const isOwner = actorRole === "super_admin";
  const isEditor = isOwner || actorRole === "editor";
  const hasWhy = form.document.content.some(
    (node) =>
      node.type === "heading" &&
      node.content?.some((part) => part.text.trim() === whyItMattersHeading),
  );
  const saveState = busy
    ? "Saving…"
    : !story
      ? "Not saved yet"
      : hasUnsavedChanges
        ? live
          ? "Changes not published"
          : "Not saved yet"
        : "All changes saved";
  /** The one button that moves this story forward, for the people who may press it. */
  const nextStep = (() => {
    if (status === "researching" && canWrite) return { to: "draft", label: "Return to draft" };
    if (status === "draft" && canWrite)
      return { to: "editorial_review", label: "Send to the editor" };
    if (status === "editorial_review" && isEditor)
      return { to: "ready_for_review", label: "Send to the owner" };
    if (status === "ready_for_review" && isOwner)
      return { to: "owner_review", label: "Start owner review" };
    if (status === "owner_review" && isOwner) return { to: "approved", label: "Approve" };
    if (status === "approved" && isOwner) return { to: "published", label: "Publish now" };
    if (status === "scheduled" && isOwner)
      return { to: "published", label: "Publish scheduled story" };
    return null;
  })();

  return (
    <main className="newsroom-shell editor-page">
      <header className="editor-bar">
        <Link href="/newsroom">Back to stories</Link>
        <span
          className="newsroom-save-state"
          data-state={busy ? "saving" : hasUnsavedChanges || !story ? "unsaved" : "saved"}
        >
          {saveState}
        </span>
        {canWrite && !live && (
          <button
            type="button"
            className={story ? "nr-button" : "nr-button nr-button-primary"}
            disabled={busy}
            onClick={saveNow}
          >
            {story ? "Save" : "Save draft"}
          </button>
        )}
      </header>
      <h1 className="sr-only">{story ? "Edit story" : "New story"}</h1>
      <div className="editor-grid">
        <div className="editor-main">
          <section className="editor-sheet" aria-label="Story">
            <label className="editor-headline">
              <span>Headline</span>
              <textarea
                value={form.headline}
                disabled={!canWrite}
                rows={2}
                maxLength={180}
                placeholder="What happened, in one line"
                onChange={(event) => updateHeadline(event.target.value.replace(/\n/g, " "))}
              />
            </label>
            <label className="editor-standfirst">
              <span>Summary</span>
              <textarea
                value={form.standfirst}
                disabled={!canWrite}
                onChange={(event) => update("standfirst", event.target.value)}
                rows={3}
                maxLength={500}
                placeholder="One or two sentences that tell the whole story"
              />
            </label>
            <div className="editor-composer">
              {editor && (
                <EditorToolbar
                  editor={editor}
                  disabled={!canWrite}
                  canReview={isEditor}
                  storyId={story?.id}
                  hasWhy={hasWhy}
                  onMessage={notify}
                />
              )}
              <EditorContent editor={editor} className="editor-text" aria-label="Story text" />
            </div>
          </section>

          <section className="editor-panel" aria-label="Cover picture">
            <NewsroomHeroMedia
              hero={form.hero}
              canWrite={canWrite}
              canApprove={isEditor}
              storyId={story?.id}
              onChange={(hero) => update("hero", hero)}
            />
          </section>

          <section className="editor-panel" aria-label="Sources">
            <h2>Sources ({form.sources.length})</h2>
            <p className="newsroom-note">Add the original reports this story is based on.</p>
            <ol className="newsroom-source-list">
              {form.sources.map((source) => (
                <li key={source.id}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.publisher}: {source.title}
                  </a>{" "}
                  <small>{source.authority.replaceAll("_", " ")}</small>
                </li>
              ))}
            </ol>
            {canWrite && (
              <div className="newsroom-field-row">
                <label>
                  Publisher
                  <input
                    value={sourcePublisher}
                    onChange={(event) => setSourcePublisher(event.target.value)}
                  />
                </label>
                <label>
                  Source title
                  <input
                    value={sourceTitle}
                    onChange={(event) => setSourceTitle(event.target.value)}
                  />
                </label>
                <label>
                  URL
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(event) => setSourceUrl(event.target.value)}
                  />
                </label>
                <label>
                  How strong is it?
                  <select
                    value={sourceAuthority}
                    onChange={(event) =>
                      setSourceAuthority(
                        event.target.value as StoryInput["sources"][number]["authority"],
                      )
                    }
                  >
                    <option value="primary">Primary</option>
                    <option value="trusted_secondary">Trusted secondary</option>
                    <option value="specialist_secondary">Specialist secondary</option>
                    <option value="discovery">Discovery only</option>
                    <option value="user_submitted">User submission</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !sourcePublisher.trim() ||
                      !sourceTitle.trim() ||
                      !/^https?:\/\//i.test(sourceUrl) ||
                      !URL.canParse(sourceUrl)
                    )
                      return;
                    update("sources", [
                      ...form.sources,
                      {
                        id: crypto.randomUUID(),
                        publisher: sourcePublisher.trim(),
                        title: sourceTitle.trim(),
                        url: sourceUrl.trim(),
                        authority: sourceAuthority,
                        accessState: "accessible",
                        retrievedAt: new Date().toISOString(),
                      },
                    ]);
                    setSourcePublisher("");
                    setSourceTitle("");
                    setSourceUrl("");
                  }}
                >
                  Add source
                </button>
              </div>
            )}
          </section>

          <details className="editor-panel">
            <summary>Which source backs each paragraph</summary>
            {citableBlocks.length ? (
              <div className="newsroom-citation-list">
                {citableBlocks.map(({ node, index }) => (
                  <label key={index}>
                    {blockPreview(node)}
                    <select
                      disabled={!canWrite || !form.sources.length}
                      value={
                        form.citations.find((citation) => citation.blockIndex === index)
                          ?.sourceId ?? ""
                      }
                      onChange={(event) =>
                        update("citations", [
                          ...form.citations.filter((citation) => citation.blockIndex !== index),
                          ...(event.target.value
                            ? [{ blockIndex: index, sourceId: event.target.value }]
                            : []),
                        ])
                      }
                    >
                      <option value="">No source selected</option>
                      {form.sources.map((source) => (
                        <option key={source.id} value={source.id}>
                          {source.publisher}: {source.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            ) : (
              <p>Add a body block to cite.</p>
            )}
          </details>

          <details className="editor-panel">
            <summary>Facts to verify ({form.claims.length})</summary>
            <ul>
              {form.claims.map((claim) => (
                <li key={claim.id}>
                  <span>{claim.text}</span>
                  <div className="newsroom-field-row">
                    <label>
                      Verification
                      <select
                        disabled={!canWrite}
                        value={claim.status}
                        onChange={(event) =>
                          update(
                            "claims",
                            form.claims.map((item) =>
                              item.id === claim.id
                                ? { ...item, status: event.target.value as typeof claim.status }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="unverified">Unverified</option>
                        <option value="partially_verified">Partially verified</option>
                        <option value="verified">Verified</option>
                        <option value="contested">Contested</option>
                        <option value="unsupported">Unsupported</option>
                        <option value="obsolete">Obsolete</option>
                      </select>
                    </label>
                    <fieldset className="newsroom-claim-sources">
                      <legend>Supporting sources</legend>
                      {form.sources.length ? (
                        form.sources.map((source) => (
                          <label key={source.id}>
                            <input
                              type="checkbox"
                              disabled={!canWrite}
                              checked={claim.sourceIds.includes(source.id)}
                              onChange={(event) =>
                                update(
                                  "claims",
                                  form.claims.map((item) =>
                                    item.id === claim.id
                                      ? {
                                          ...item,
                                          sourceIds: event.target.checked
                                            ? [...item.sourceIds, source.id]
                                            : item.sourceIds.filter((id) => id !== source.id),
                                        }
                                      : item,
                                  ),
                                )
                              }
                            />
                            {source.publisher}: {source.title}
                          </label>
                        ))
                      ) : (
                        <span>Add sources above first.</span>
                      )}
                    </fieldset>
                    <label>
                      Contradictory source
                      <select
                        disabled={!canWrite || !form.sources.length}
                        value={
                          claim.evidence?.find((evidence) => evidence.relation === "contradicts")
                            ?.sourceId ?? ""
                        }
                        onChange={(event) =>
                          update(
                            "claims",
                            form.claims.map((item) =>
                              item.id === claim.id
                                ? {
                                    ...item,
                                    evidence: [
                                      ...(item.evidence ?? []).filter(
                                        (evidence) => evidence.relation !== "contradicts",
                                      ),
                                      ...(event.target.value
                                        ? [
                                            {
                                              sourceId: event.target.value,
                                              relation: "contradicts" as const,
                                            },
                                          ]
                                        : []),
                                    ],
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">No contradiction recorded</option>
                        {form.sources.map((source) => (
                          <option key={source.id} value={source.id}>
                            {source.publisher}: {source.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Confidence (0–100%)
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        disabled={!canWrite}
                        value={
                          claim.confidence === undefined ? "" : Math.round(claim.confidence * 100)
                        }
                        onChange={(event) =>
                          update(
                            "claims",
                            form.claims.map((item) =>
                              item.id === claim.id
                                ? {
                                    ...item,
                                    confidence:
                                      event.target.value === ""
                                        ? undefined
                                        : Number(event.target.value) / 100,
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                  </div>
                </li>
              ))}
            </ul>
            {canWrite && (
              <div className="newsroom-field-row">
                <label>
                  Claim to verify
                  <input value={claimText} onChange={(event) => setClaimText(event.target.value)} />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!claimText.trim()) return;
                    update("claims", [
                      ...form.claims,
                      {
                        id: crypto.randomUUID(),
                        text: claimText.trim(),
                        status: "unverified",
                        important: true,
                        sourceIds: [],
                      },
                    ]);
                    setClaimText("");
                  }}
                >
                  Add claim
                </button>
              </div>
            )}
          </details>
        </div>

        <aside className="editor-side">
          <section className="editor-panel" aria-label="Next step">
            <h2>Next step</h2>
            <p>
              <span className="nr-status" data-status={status}>
                {story ? statusLabels[status] : "New"}
              </span>
            </p>
            {!story && <p>Write a headline and a summary, then save the draft.</p>}
            {story && isOwner && !live && waitingForOwner && (
              <Link
                className="nr-button nr-button-primary"
                href={`/newsroom/story/${story.id}/review`}
              >
                Review and publish
              </Link>
            )}
            {story && nextStep && (
              <button
                type="button"
                className={`nr-button${isOwner && waitingForOwner ? "" : " nr-button-primary"}`}
                onClick={() => transition(nextStep.to)}
                disabled={busy}
              >
                {nextStep.label}
              </button>
            )}
            {story && isOwner && !live && !waitingForOwner && (
              <Link className="nr-button" href={`/newsroom/story/${story.id}/review`}>
                Open the review page
              </Link>
            )}
            {story && status === "approved" && isOwner && (
              <details>
                <summary>Publish later</summary>
                <label>
                  Day and time
                  <input
                    type="datetime-local"
                    value={scheduleLocal}
                    onChange={(event) => setScheduleLocal(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="nr-button"
                  onClick={schedule}
                  disabled={busy || !scheduleLocal}
                >
                  Schedule
                </button>
              </details>
            )}
            {story && status === "ready_for_review" && isEditor && (
              <details>
                <summary>Send the owner a private link</summary>
                <button
                  type="button"
                  className="nr-button"
                  disabled={busy}
                  onClick={createReviewLink}
                >
                  Make a one-time link
                </button>
                {reviewLink && (
                  <label>
                    Copy this link. It works once, for 30 minutes.
                    <input value={reviewLink} readOnly onFocus={(event) => event.target.select()} />
                  </label>
                )}
              </details>
            )}
            {story && live && (
              <>
                <Link className="nr-button" href={`/article/${story.slug}`} target="_blank">
                  View on the website
                </Link>
                {isOwner && (
                  <>
                    <label>
                      What did you correct? Readers will see this.
                      <textarea
                        rows={3}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="nr-button nr-button-primary"
                      disabled={busy}
                      onClick={publishCorrection}
                    >
                      Publish correction
                    </button>
                  </>
                )}
              </>
            )}
          </section>

          {story && (
            <section className="editor-panel" aria-label="Before publishing">
              <h2>Before publishing</h2>
              {qualityIssues.length ? (
                <ul className="editor-issues">
                  {qualityIssues.map((issue, index) => (
                    <li key={`${issue.code}-${index}`} data-blocking={issue.blocking}>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="editor-ready">Nothing to fix.</p>
              )}
            </section>
          )}

          <section className="editor-panel" aria-label="Story details">
            <h2>Details</h2>
            <label>
              Section
              <select
                value={form.category}
                disabled={!canWrite}
                onChange={(event) => update("category", event.target.value)}
              >
                {categories
                  .filter((item) => item.slug !== "latest")
                  .map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Kind of story
              <select
                value={form.type}
                disabled={!canWrite}
                onChange={(event) => update("type", event.target.value as StoryInput["type"])}
              >
                <option value="news">News</option>
                <option value="analysis">Analysis</option>
                <option value="explainer">Explainer</option>
                <option value="product_update">Product update</option>
                <option value="opportunity">Opportunity</option>
                <option value="research_report">Research report</option>
              </select>
            </label>
            <label>
              Checking needed
              <select
                value={form.riskLevel ?? "standard"}
                disabled={!canWrite}
                onChange={(event) => update("riskLevel", event.target.value as "standard" | "high")}
              >
                <option value="standard">Normal</option>
                <option value="high">High risk: two separate sources</option>
              </select>
            </label>
            <label>
              Web address
              <input
                value={form.slug}
                disabled={!canWrite}
                onChange={(event) => {
                  setSlugCustomized(true);
                  update("slug", slugFromHeadline(event.target.value));
                }}
                pattern="[a-z0-9-]+"
              />
            </label>
            <p className="newsroom-note">
              {form.slug ? `/article/${form.slug}` : "It is made from the headline as you type."}
            </p>
            {canWrite && slugCustomized && (
              <button
                type="button"
                className="nr-button"
                onClick={() => {
                  setSlugCustomized(false);
                  update("slug", slugFromHeadline(form.headline));
                }}
              >
                Make it from the headline
              </button>
            )}
            <p className="newsroom-note">By {form.authorName}</p>
          </section>

          {story && (
            <details className="editor-panel">
              <summary>History</summary>
              <p>
                <Link href={`/newsroom/story/${story.id}/history`}>Compare saved versions</Link>
              </p>
              <ol className="newsroom-audit">
                {history.map((item, index) => (
                  <li key={index}>
                    <time dateTime={item.at}>
                      {new Date(item.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                    </time>
                    : {item.action}
                    {item.reason && `. ${item.reason}`}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </aside>
      </div>
    </main>
  );
}
