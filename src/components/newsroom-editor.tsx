"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { NewsroomMediaLibrary } from "./newsroom-media-library";
import { TsdMediaImage } from "./tsd-media-image";
import { TsdYoutube } from "./tsd-youtube";
import { youtubeVideoId } from "@/modules/publication/youtube";
import { categories } from "@/modules/publication/categories";
import type { StaffRole } from "@/modules/newsroom/policy";
import { checkStoryQuality } from "@/modules/newsroom/quality";
import { blockPreview } from "@/modules/newsroom/editor-preview";
import { slugFromHeadline } from "@/modules/newsroom/slug";
import { NewsroomHeroMedia } from "./newsroom-hero-media";
import { publicMediaPath } from "@/modules/media/contracts";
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
  const [linkUrl, setLinkUrl] = useState("");
  const [revision, setRevision] = useState(story?.revision ?? 0);
  const [status, setStatus] = useState(story?.status ?? "draft");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sourcePublisher, setSourcePublisher] = useState("");
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceAuthority, setSourceAuthority] =
    useState<StoryInput["sources"][number]["authority"]>("primary");
  const [claimText, setClaimText] = useState("");
  const [reason, setReason] = useState("");
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [reviewLink, setReviewLink] = useState("");
  const [bodyMediaOpen, setBodyMediaOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTitle, setVideoTitle] = useState("");
  const [videoCredit, setVideoCredit] = useState("");
  const [, refreshToolbar] = useState(0);
  const inFlight = useRef(false);
  const revisionRef = useRef(revision);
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
    onUpdate: ({ editor }) =>
      setForm((previous) => ({ ...previous, document: editor.getJSON() as EditorDocument })),
    onSelectionUpdate: () => refreshToolbar((value) => value + 1),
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
  function applyLink() {
    if (!editor) return;
    try {
      const url = new URL(linkUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid protocol");
      if (editor.state.selection.empty) {
        setMessage("Select words in the story body before adding a link.");
        return;
      }
      editor.chain().focus().setLink({ href: url.toString() }).run();
      setLinkUrl("");
      setMessage("Link added to the selected text.");
    } catch {
      setMessage("Enter a valid https:// or http:// link.");
    }
  }

  async function save(input = form): Promise<number | null> {
    if (inFlight.current) return null;
    const snapshot = JSON.stringify(input);
    if (story && snapshot === savedSnapshot) {
      setMessage("All changes saved.");
      return revisionRef.current;
    }
    inFlight.current = true;
    setBusy(true);
    setMessage("Saving…");
    try {
      const response = await fetch(
        story ? `/api/newsroom/stories/${story.id}` : "/api/newsroom/stories",
        {
          method: story ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(story ? { expectedRevision: revisionRef.current, input } : input),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        setMessage(
          response.status === 409
            ? "This story changed in another session. Reload before editing again."
            : result.code === "INVALID_INPUT"
              ? `Check required fields and editor content. ${result.issues?.[0]?.message ?? ""}`
              : `Save failed: ${result.code ?? response.status}`,
        );
        return null;
      }
      revisionRef.current = result.story.revision;
      setRevision(result.story.revision);
      setSavedSnapshot(snapshot);
      setMessage(`Saved revision ${result.story.revision}`);
      if (!story) window.location.assign(`/newsroom/story/${result.story.id}`);
      return result.story.revision;
    } catch {
      setMessage("Save failed. Your draft remains in this browser; try again.");
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (
      !story ||
      !hasUnsavedChanges ||
      !["draft", "researching", "editorial_review", "ready_for_review"].includes(status)
    )
      return;
    const timer = window.setTimeout(() => {
      void save(form);
    }, 2500);
    return () => window.clearTimeout(timer);
    // Autosave follows the current form snapshot; save itself is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, story?.id, status, savedSnapshot]);

  async function transition(to: string) {
    if (!story) return;
    if (inFlight.current) {
      setMessage("A save is in progress. Wait for it to finish, then choose the action again.");
      return;
    }
    const savedRevision = ["draft", "researching", "editorial_review", "ready_for_review"].includes(
      status,
    )
      ? await save()
      : revisionRef.current;
    if (!savedRevision) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/stories/${story.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: savedRevision,
          to,
          reason: reason.trim() || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(
          `Transition blocked: ${result.code ?? response.status}. Review sources, citations, claims and media rights.`,
        );
        return;
      }
      revisionRef.current = result.story.revision;
      setRevision(result.story.revision);
      setStatus(result.story.status);
      setMessage(`Moved to ${result.story.status.replaceAll("_", " ")}.`);
    } catch {
      setMessage("Transition failed. Refresh the story status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  async function schedule() {
    if (!story || actorRole !== "super_admin" || status !== "approved" || !scheduleLocal) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/stories/${story.id}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: revisionRef.current,
          scheduledAt: new Date(scheduleLocal).toISOString(),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(`Scheduling blocked: ${result.code ?? response.status}`);
        return;
      }
      revisionRef.current = result.story.revision;
      setRevision(result.story.revision);
      setStatus(result.story.status);
      setMessage("Scheduled for manual owner publication after the selected time.");
    } catch {
      setMessage("Scheduling failed. Verify the date and retry.");
    } finally {
      setBusy(false);
    }
  }

  async function createReviewLink() {
    if (!story || status !== "ready_for_review") return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/newsroom/stories/${story.id}/review-link`, {
        method: "POST",
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(`Review link unavailable: ${result.code ?? response.status}`);
        return;
      }
      setReviewLink(result.url);
      setMessage("One-time owner review link created. It expires in 30 minutes.");
    } catch {
      setMessage("Could not create the review link.");
    } finally {
      setBusy(false);
    }
  }

  async function publishCorrection() {
    if (
      !story ||
      !["published", "updated"].includes(status) ||
      actorRole !== "super_admin" ||
      inFlight.current
    )
      return;
    if (reason.trim().length < 10) {
      setMessage("Describe the correction in at least 10 characters.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/stories/${story.id}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevision: revisionRef.current,
          input: form,
          note: reason.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(`Correction blocked: ${result.code ?? response.status}`);
        return;
      }
      revisionRef.current = result.story.revision;
      setRevision(result.story.revision);
      setStatus(result.story.status);
      setMessage("Correction published with a visible notice and preserved history.");
      setReason("");
    } catch {
      setMessage("Correction failed. Your edits remain in this browser.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const qualityIssues = story ? checkStoryQuality({ ...story, ...form }) : [];
  const citableBlocks = form.document.content
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => node.type !== "heading" && node.type !== "image");

  return (
    <main className="newsroom-shell newsroom-editor-page">
      <header className="newsroom-top newsroom-editor-top">
        <div>
          <p className="eyebrow">
            <Link href="/newsroom">Newsroom</Link> / {story ? "Story" : "New story"}
          </p>
          <h1>{story ? "Edit story" : "Create a story"}</h1>
          <p>
            {story
              ? "Make this story accurate, clear, and ready for review."
              : "Start with a strong headline, then build the article below."}
          </p>
        </div>
        <div className="newsroom-editor-header-actions">
          <span
            className="newsroom-save-state"
            data-state={busy ? "saving" : hasUnsavedChanges || !story ? "unsaved" : "saved"}
          >
            {busy
              ? "Saving…"
              : !story
                ? "New draft"
                : hasUnsavedChanges
                  ? "Unsaved changes"
                  : "All changes saved"}
          </span>
          {canWrite && !["published", "updated"].includes(status) && (
            <button type="button" disabled={busy} onClick={() => void save()}>
              {story ? "Save story" : "Create draft"}
            </button>
          )}
          <Link href="/newsroom">Back to newsroom</Link>
        </div>
      </header>
      <div className="newsroom-editor-grid">
        <div className="newsroom-editor-main">
          <section className="newsroom-panel newsroom-writing" aria-label="Story editor">
            <div className="newsroom-section-heading">
              <div>
                <p className="eyebrow">STORY CONTENT</p>
                <h2>Writing desk</h2>
              </div>
              <span className="newsroom-editor-stage">
                {status.replaceAll("_", " ")} · Version {revision}
              </span>
            </div>
            <div className="newsroom-writing-lead">
              <label>
                Headline
                <input
                  value={form.headline}
                  disabled={!canWrite}
                  onChange={(event) => updateHeadline(event.target.value)}
                  maxLength={180}
                />
              </label>
              <label>
                Standfirst
                <textarea
                  value={form.standfirst}
                  disabled={!canWrite}
                  onChange={(event) => update("standfirst", event.target.value)}
                  rows={3}
                  maxLength={500}
                />
              </label>
            </div>
            <div className="newsroom-composer">
              <div className="newsroom-toolbar" role="toolbar" aria-label="Story formatting">
                {[
                  ["Paragraph", "P", () => editor?.chain().focus().setParagraph().run()],
                  ["Bold", "B", () => editor?.chain().focus().toggleBold().run()],
                  ["Italic", "I", () => editor?.chain().focus().toggleItalic().run()],
                  ["Underline", "U", () => editor?.chain().focus().toggleUnderline().run()],
                  ["Strikethrough", "S", () => editor?.chain().focus().toggleStrike().run()],
                  [
                    "Heading 2",
                    "H₂",
                    () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
                  ],
                  [
                    "Heading 3",
                    "H₃",
                    () => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
                  ],
                  ["Quote", "❝", () => editor?.chain().focus().toggleBlockquote().run()],
                  [
                    "Bulleted list",
                    "• List",
                    () => editor?.chain().focus().toggleBulletList().run(),
                  ],
                  [
                    "Numbered list",
                    "1. List",
                    () => editor?.chain().focus().toggleOrderedList().run(),
                  ],
                  ["Undo", "↶", () => editor?.chain().focus().undo().run()],
                  ["Redo", "↷", () => editor?.chain().focus().redo().run()],
                  [
                    "Clear formatting",
                    "Tx",
                    () => editor?.chain().focus().unsetAllMarks().clearNodes().run(),
                  ],
                ].map(([label, symbol, action]) => {
                  const pressed =
                    label === "Paragraph"
                      ? editor?.isActive("paragraph")
                      : label === "Heading 2"
                        ? editor?.isActive("heading", { level: 2 })
                        : label === "Heading 3"
                          ? editor?.isActive("heading", { level: 3 })
                          : label === "Quote"
                            ? editor?.isActive("blockquote")
                            : label === "Bulleted list"
                              ? editor?.isActive("bulletList")
                              : label === "Numbered list"
                                ? editor?.isActive("orderedList")
                                : ["Bold", "Italic", "Underline", "Strikethrough"].includes(
                                      label as string,
                                    )
                                  ? editor?.isActive(
                                      label === "Strikethrough"
                                        ? "strike"
                                        : (label as string).toLowerCase(),
                                    )
                                  : undefined;
                  return (
                    <button
                      key={label as string}
                      type="button"
                      disabled={!canWrite}
                      aria-label={label as string}
                      aria-pressed={pressed}
                      title={label as string}
                      onClick={action as () => void}
                    >
                      <span aria-hidden="true">{symbol as string}</span>
                    </button>
                  );
                })}
              </div>
              <div className="newsroom-link-control">
                <details>
                  <summary>Insert YouTube video</summary>
                  <label>
                    Video URL{" "}
                    <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} />
                  </label>
                  <label>
                    Title{" "}
                    <input value={videoTitle} onChange={(e) => setVideoTitle(e.target.value)} />
                  </label>
                  <label>
                    Source credit{" "}
                    <input value={videoCredit} onChange={(e) => setVideoCredit(e.target.value)} />
                  </label>
                  <button
                    type="button"
                    disabled={!canWrite || !editor}
                    onClick={() => {
                      const videoId = youtubeVideoId(videoUrl.trim());
                      if (!videoId || !videoTitle.trim() || !videoCredit.trim()) {
                        setMessage("Enter a valid YouTube URL, title and source credit.");
                        return;
                      }
                      editor
                        ?.chain()
                        .focus()
                        .insertContent({
                          type: "youtube",
                          attrs: {
                            videoId,
                            title: videoTitle.trim(),
                            attribution: videoCredit.trim(),
                          },
                        })
                        .run();
                      setVideoUrl("");
                      setVideoTitle("");
                      setVideoCredit("");
                      setMessage("Video inserted.");
                    }}
                  >
                    Insert video
                  </button>
                </details>
                <label>
                  Link URL
                  <input
                    type="url"
                    value={linkUrl}
                    disabled={!canWrite}
                    placeholder="https://example.com"
                    onChange={(event) => setLinkUrl(event.target.value)}
                  />
                </label>
                <button type="button" disabled={!canWrite || !editor} onClick={applyLink}>
                  Link selected text
                </button>
                <button
                  type="button"
                  disabled={!canWrite || !editor}
                  onClick={() => editor?.chain().focus().unsetLink().run()}
                >
                  Remove link
                </button>
                <button
                  type="button"
                  disabled={!canWrite || !editor}
                  onClick={() => setBodyMediaOpen((open) => !open)}
                >
                  {bodyMediaOpen ? "Close media library" : "Insert image"}
                </button>
              </div>
              {bodyMediaOpen && (
                <NewsroomMediaLibrary
                  compact
                  canReview={["super_admin", "editor"].includes(actorRole)}
                  storyId={story?.id}
                  onSelect={(asset) => {
                    editor
                      ?.chain()
                      .focus()
                      .insertContent({
                        type: "image",
                        attrs: {
                          mediaAssetId: asset.id,
                          src: publicMediaPath(asset.id),
                          alt: asset.alt,
                          width: asset.width ?? 1200,
                          height: asset.height ?? 675,
                          caption: asset.caption ?? "",
                          credit: asset.credit ?? "",
                        },
                      })
                      .run();
                    setBodyMediaOpen(false);
                    setMessage(
                      "Image inserted. Rights approval is still required before publication.",
                    );
                  }}
                />
              )}
              <div className="newsroom-editor-scroll">
                <EditorContent
                  editor={editor}
                  className="newsroom-tiptap"
                  aria-label="Story body"
                />
              </div>
            </div>
            <p className="newsroom-editor-tip">
              The writing area scrolls independently. Formatting stays visible above it.
            </p>
          </section>
          <section className="newsroom-panel newsroom-identity" aria-label="Story details">
            <div className="newsroom-section-heading">
              <div>
                <p className="eyebrow">PUBLICATION DETAILS</p>
                <h2>Story details</h2>
              </div>
              <span>How readers will find this story</span>
            </div>
            <div className="newsroom-fields">
              <label>
                Slug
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
              <div className="newsroom-slug-help">
                <span>
                  {form.slug
                    ? `/article/${form.slug}`
                    : "The URL appears as you type the headline."}
                </span>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setSlugCustomized(false);
                      update("slug", slugFromHeadline(form.headline));
                    }}
                  >
                    Use headline
                  </button>
                )}
              </div>
              <div className="newsroom-field-row">
                <label>
                  Type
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
                    <option value="research_report">Research/report</option>
                  </select>
                </label>
                <label>
                  Category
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
              </div>
              <label>
                Risk level
                <select
                  value={form.riskLevel ?? "standard"}
                  disabled={!canWrite}
                  onChange={(event) =>
                    update("riskLevel", event.target.value as "standard" | "high")
                  }
                >
                  <option value="standard">Standard verification</option>
                  <option value="high">High risk · two independent sources</option>
                </select>
              </label>
              <label>
                Public byline
                <input value={form.authorName} disabled readOnly />
              </label>
            </div>
            <NewsroomHeroMedia
              hero={form.hero}
              canWrite={canWrite}
              canApprove={["super_admin", "editor"].includes(actorRole)}
              storyId={story?.id}
              onChange={(hero) => update("hero", hero)}
            />
          </section>
          <section
            className="newsroom-panel newsroom-evidence"
            aria-label="Evidence and verification"
          >
            <div className="newsroom-section-heading">
              <div>
                <p className="eyebrow">REPORTING CHECKS</p>
                <h2>Evidence and verification</h2>
              </div>
              <span>Source-backed work for editorial review</span>
            </div>
            <h3>Sources</h3>
            <p className="newsroom-note">
              Use original, accessible sources. Each factual paragraph needs a linked source before
              owner review.
            </p>
            <ol className="newsroom-source-list">
              {form.sources.map((source) => (
                <li key={source.id}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.publisher} — {source.title}
                  </a>{" "}
                  <small>{source.authority}</small>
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
                  Authority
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
            <h3>Citations</h3>
            {citableBlocks.length ? (
              <div className="newsroom-citation-list">
                {citableBlocks.map(({ node, index }) => (
                  <label key={index}>
                    Body block {index + 1}: {blockPreview(node)}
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
                          {source.publisher} — {source.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            ) : (
              <p>Add a body block to cite.</p>
            )}
            <h3>Important claims</h3>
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
                            {source.publisher} — {source.title}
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
                            {source.publisher} — {source.title}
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
            <div className="newsroom-actions">
              {canWrite && !["published", "updated"].includes(status) && (
                <button
                  type="button"
                  className="newsroom-button"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {story ? "Save now" : "Create draft"}
                </button>
              )}
              {actorRole === "super_admin" && ["published", "updated"].includes(status) && (
                <button
                  type="button"
                  className="newsroom-button"
                  disabled={busy}
                  onClick={() => void publishCorrection()}
                >
                  Publish correction
                </button>
              )}
              <span
                className="newsroom-save-state"
                data-state={busy ? "saving" : hasUnsavedChanges || !story ? "unsaved" : "saved"}
              >
                {busy
                  ? "Saving…"
                  : !story
                    ? "Draft not created"
                    : hasUnsavedChanges
                      ? "Unsaved changes"
                      : "All changes saved"}
              </span>
              <p role="status">{message}</p>
            </div>
          </section>
        </div>
        <aside className="newsroom-panel newsroom-side">
          <h2>Quality gate</h2>
          {!story ? (
            <p>
              Save a draft to run publication checks. A story needs a headline, standfirst, body,
              sources and citations before review.
            </p>
          ) : qualityIssues.length ? (
            <ul>
              {qualityIssues.map((issue, index) => (
                <li key={`${issue.code}-${index}`}>{issue.message}</li>
              ))}
            </ul>
          ) : (
            <p>No blocking issues in the current draft.</p>
          )}
          <h2>Review path</h2>
          <p>
            AI and collected material cannot approve or publish a story. The owner reviews the final
            source-backed version.
          </p>
          {story && actorRole === "super_admin" && (
            <p>
              <Link href={`/newsroom/story/${story.id}/review`}>Open owner review workspace</Link>
            </p>
          )}
          {story &&
            status === "ready_for_review" &&
            ["editor", "super_admin"].includes(actorRole) && (
              <div className="newsroom-review-link">
                <button type="button" disabled={busy} onClick={() => void createReviewLink()}>
                  Create one-time owner link
                </button>
                {reviewLink && (
                  <label>
                    Copy this private link
                    <input value={reviewLink} readOnly onFocus={(event) => event.target.select()} />
                  </label>
                )}
              </div>
            )}
          {story && (
            <>
              <div className="newsroom-actions">
                {status === "researching" && canWrite && (
                  <button onClick={() => void transition("draft")} disabled={busy}>
                    Return to draft
                  </button>
                )}
                {status === "draft" && canWrite && (
                  <button onClick={() => void transition("editorial_review")} disabled={busy}>
                    Send to editor
                  </button>
                )}
                {status === "editorial_review" && ["editor", "super_admin"].includes(actorRole) && (
                  <button
                    type="button"
                    onClick={() => void transition("ready_for_review")}
                    disabled={busy}
                  >
                    Ready for owner
                  </button>
                )}
                {status === "ready_for_review" && actorRole === "super_admin" && (
                  <button onClick={() => void transition("owner_review")} disabled={busy}>
                    Start owner review
                  </button>
                )}
                {status === "owner_review" && actorRole === "super_admin" && (
                  <button onClick={() => void transition("approved")} disabled={busy}>
                    Approve
                  </button>
                )}
                {status === "approved" && actorRole === "super_admin" && (
                  <button onClick={() => void transition("published")} disabled={busy}>
                    Publish
                  </button>
                )}
                {status === "approved" && actorRole === "super_admin" && (
                  <>
                    <label>
                      Schedule in your local time
                      <input
                        type="datetime-local"
                        value={scheduleLocal}
                        onChange={(event) => setScheduleLocal(event.target.value)}
                      />
                    </label>
                    <button onClick={() => void schedule()} disabled={busy || !scheduleLocal}>
                      Schedule
                    </button>
                  </>
                )}
                {status === "scheduled" && actorRole === "super_admin" && (
                  <button onClick={() => void transition("published")} disabled={busy}>
                    Publish scheduled story
                  </button>
                )}
              </div>
              <label>
                {["published", "updated"].includes(status)
                  ? "Visible correction notice"
                  : "Reason for hold, rejection or archive"}
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              <details className="newsroom-audit-disclosure">
                <summary>Story history</summary>
                <p>
                  <Link href={`/newsroom/story/${story.id}/history`}>Compare saved revisions</Link>
                </p>
                <ol className="newsroom-audit">
                  {history.map((item, index) => (
                    <li key={index}>
                      <time dateTime={item.at}>
                        {new Date(item.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                      </time>{" "}
                      — {item.action}
                      {item.reason && `: ${item.reason}`}
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
