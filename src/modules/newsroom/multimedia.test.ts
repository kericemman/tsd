import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { newDraft, storyBlocks, editorDocumentSchema } from "./story";
import { youtubeVideoId } from "@/modules/publication/youtube";

test("multimedia blocks retain placement, credits and section citations", () => {
  const sourceId = randomUUID();
  const assetId = randomUUID();
  const story = newDraft({
    slug: "multimedia-fixture",
    headline: "Synthetic multimedia fixture",
    standfirst: "A development-only rendering check.",
    authorName: "Tech Stories Daily Team",
    type: "news",
    category: "kenya",
    hero: {
      src: "/api/media/" + assetId,
      mediaAssetId: assetId,
      alt: "Synthetic diagram",
      width: 1200,
      height: 630,
      caption: "Conceptual diagram",
      credit: "TSD illustration",
      rightsStatus: "approved",
      generated: true,
    },
    document: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "A sourced fixture paragraph." }] },
        {
          type: "image",
          attrs: {
            mediaAssetId: assetId,
            src: "/api/media/" + assetId,
            alt: "Synthetic diagram",
            width: 1200,
            height: 630,
            caption: "Conceptual diagram",
            credit: "TSD illustration",
          },
        },
        {
          type: "youtube",
          attrs: { videoId: "abcdefghijk", title: "Fixture video", attribution: "Fixture channel" },
        },
        { type: "paragraph", content: [{ type: "text", text: "A second sourced paragraph." }] },
      ],
    },
    sources: [
      {
        id: sourceId,
        title: "Fixture source",
        publisher: "Fixture",
        url: "https://example.org",
        authority: "primary",
        accessState: "accessible",
        retrievedAt: new Date().toISOString(),
      },
    ],
    citations: [
      { blockIndex: 0, sourceId },
      { blockIndex: 3, sourceId },
    ],
    claims: [],
  });
  const blocks = storyBlocks(story);
  assert.deepEqual(
    blocks.map((block) => block.kind),
    ["paragraph", "media", "youtube", "paragraph"],
  );
  assert.equal(blocks[1].kind === "media" && blocks[1].credit, "TSD illustration");
  assert.equal(blocks[3].kind === "paragraph" && blocks[3].parts[0].sourceIds?.[0], sourceId);
  assert.equal(youtubeVideoId("https://example.org/embed/abcdefghijk"), null);
  assert.equal(
    editorDocumentSchema.safeParse({
      type: "doc",
      content: [
        {
          type: "youtube",
          attrs: { videoId: "https://example.org", title: "Invalid", attribution: "Fixture" },
        },
      ],
    }).success,
    false,
  );
});
