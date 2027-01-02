"use client";

import { useState } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { publicMediaPath } from "@/modules/media/contracts";
import { whyItMattersHeading } from "@/modules/publication/story-headings";
import { youtubeVideoId } from "@/modules/publication/youtube";
import { NewsroomMediaLibrary } from "./newsroom-media-library";

type Panel = "link" | "picture" | "video" | null;

const icons = {
  bullets: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01",
  numbers: "M10 6h11M10 12h11M10 18h11M4 4v4M3 11h2l-2 3h2M3 17h2v3H3",
  quote: "M4 11h5v7H4zM4 11c0-3 1-5 4-6M14 11h5v7h-5zM14 11c0-3 1-5 4-6",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  picture: "M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 4M16 9h.01",
  video: "M3 6h18v12H3zM10 9l5 3-5 3z",
  undo: "M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5v1",
  redo: "m15 7 5 5-5 5M20 12H10a5 5 0 0 0-5 5v1",
  clear: "M6 5h13M12 5l-3 14M4 4l16 16",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function EditorToolbar({
  editor,
  disabled,
  canReview,
  storyId,
  hasWhy,
  onMessage,
}: {
  editor: Editor;
  disabled: boolean;
  canReview: boolean;
  storyId?: string;
  hasWhy: boolean;
  onMessage: (tone: "success" | "error", text: string) => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [video, setVideo] = useState({ url: "", title: "", credit: "" });
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      style: editor.isActive("heading", { level: 2 })
        ? "2"
        : editor.isActive("heading", { level: 3 })
          ? "3"
          : "text",
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      bullets: editor.isActive("bulletList"),
      numbers: editor.isActive("orderedList"),
      quote: editor.isActive("blockquote"),
      link: editor.isActive("link"),
      undo: editor.can().undo(),
      redo: editor.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  const toggle = (next: Panel) => setPanel((open) => (open === next ? null : next));

  function applyLink() {
    try {
      const url = new URL(linkUrl.trim());
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Invalid protocol");
      if (editor.state.selection.empty && !on.link) {
        onMessage("error", "Select the words you want to link first.");
        return;
      }
      chain().extendMarkRange("link").setLink({ href: url.toString() }).run();
      setPanel(null);
    } catch {
      onMessage("error", "Enter a full web address that starts with https://");
    }
  }

  function addVideo() {
    const videoId = youtubeVideoId(video.url.trim());
    if (!videoId || !video.title.trim() || !video.credit.trim()) {
      onMessage("error", "Enter a YouTube address, a title and who made the video.");
      return;
    }
    chain()
      .insertContent({
        type: "youtube",
        attrs: { videoId, title: video.title.trim(), attribution: video.credit.trim() },
      })
      .run();
    setVideo({ url: "", title: "", credit: "" });
    setPanel(null);
    onMessage("success", "Video added.");
  }

  const button = (
    label: string,
    face: React.ReactNode,
    action: () => void,
    pressed?: boolean,
    off = false,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled || off}
      // Keeps the selection in the text while the button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >
      {face}
    </button>
  );

  return (
    <div className="editor-tools">
      <div className="editor-toolbar" role="toolbar" aria-label="Text tools">
        <select
          aria-label="Text style"
          value={on.style}
          disabled={disabled}
          onChange={(event) => {
            if (event.target.value === "text") chain().setParagraph().run();
            else
              chain()
                .setHeading({ level: Number(event.target.value) as 2 | 3 })
                .run();
          }}
        >
          <option value="text">Text</option>
          <option value="2">Heading</option>
          <option value="3">Small heading</option>
        </select>
        <div>
          {button("Bold", <b>B</b>, () => chain().toggleBold().run(), on.bold)}
          {button("Italic", <i>I</i>, () => chain().toggleItalic().run(), on.italic)}
          {button("Underline", <u>U</u>, () => chain().toggleUnderline().run(), on.underline)}
          {button("Strikethrough", <s>S</s>, () => chain().toggleStrike().run(), on.strike)}
        </div>
        <div>
          {button(
            "Bulleted list",
            <Icon name="bullets" />,
            () => chain().toggleBulletList().run(),
            on.bullets,
          )}
          {button(
            "Numbered list",
            <Icon name="numbers" />,
            () => chain().toggleOrderedList().run(),
            on.numbers,
          )}
          {button("Quote", <Icon name="quote" />, () => chain().toggleBlockquote().run(), on.quote)}
        </div>
        <div>
          {button(
            "Link",
            <Icon name="link" />,
            () => {
              setLinkUrl(String(editor.getAttributes("link").href ?? ""));
              toggle("link");
            },
            on.link || panel === "link",
          )}
          {button("Picture", <Icon name="picture" />, () => toggle("picture"), panel === "picture")}
          {button("YouTube video", <Icon name="video" />, () => toggle("video"), panel === "video")}
        </div>
        <div>
          {button("Undo", <Icon name="undo" />, () => chain().undo().run(), undefined, !on.undo)}
          {button("Redo", <Icon name="redo" />, () => chain().redo().run(), undefined, !on.redo)}
          {button("Clear formatting", <Icon name="clear" />, () =>
            chain().unsetAllMarks().clearNodes().run(),
          )}
        </div>
        {!hasWhy && (
          <button
            type="button"
            className="editor-why"
            disabled={disabled}
            title="Add a short box that the story page shows at the top"
            onClick={() =>
              chain()
                .insertContentAt(editor.state.doc.content.size, [
                  {
                    type: "heading",
                    attrs: { level: 2 },
                    content: [{ type: "text", text: whyItMattersHeading }],
                  },
                  { type: "paragraph" },
                ])
                .focus("end")
                .run()
            }
          >
            Add “{whyItMattersHeading}”
          </button>
        )}
      </div>

      {panel === "link" && (
        <div className="editor-insert">
          <label>
            Web address
            <input
              type="url"
              value={linkUrl}
              placeholder="https://"
              autoFocus
              onChange={(event) => setLinkUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyLink();
                }
                if (event.key === "Escape") setPanel(null);
              }}
            />
          </label>
          <button type="button" className="nr-button nr-button-dark" onClick={applyLink}>
            {on.link ? "Change link" : "Add link"}
          </button>
          {on.link && (
            <button
              type="button"
              className="nr-button"
              onClick={() => {
                chain().extendMarkRange("link").unsetLink().run();
                setPanel(null);
              }}
            >
              Remove link
            </button>
          )}
        </div>
      )}
      {panel === "video" && (
        <div className="editor-insert">
          <label>
            YouTube address
            <input
              type="url"
              value={video.url}
              autoFocus
              onChange={(event) => setVideo({ ...video, url: event.target.value })}
            />
          </label>
          <label>
            Title
            <input
              value={video.title}
              onChange={(event) => setVideo({ ...video, title: event.target.value })}
            />
          </label>
          <label>
            Made by
            <input
              value={video.credit}
              onChange={(event) => setVideo({ ...video, credit: event.target.value })}
            />
          </label>
          <button type="button" className="nr-button nr-button-dark" onClick={addVideo}>
            Add video
          </button>
        </div>
      )}
      {panel === "picture" && (
        <div className="editor-insert editor-insert-library">
          <NewsroomMediaLibrary
            compact
            canReview={canReview}
            storyId={storyId}
            onSelect={(asset) => {
              chain()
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
              setPanel(null);
              onMessage(
                "success",
                "Picture added. Its rights must be approved before you publish.",
              );
            }}
          />
        </div>
      )}
    </div>
  );
}
