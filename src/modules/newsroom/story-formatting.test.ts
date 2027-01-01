import assert from "node:assert/strict";
import test from "node:test";
import { newDraft, storyBlocks, storyInputSchema } from "./story";

const base = {
  slug: "formatting-check",
  headline: "Formatting check",
  standfirst: "A formatting check.",
  type: "news" as const,
  category: "ai",
  authorName: "TDAG News Team" as const,
  sources: [],
  citations: [],
  claims: [],
};

test("safe links and inline formatting survive conversion to a public article", () => {
  const story = newDraft({
    ...base,
    document: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Source",
              marks: [
                { type: "bold" },
                { type: "link", attrs: { href: "https://example.com/report" } },
              ],
            },
          ],
        },
        {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "First", marks: [{ type: "underline" }] }],
                },
              ],
            },
          ],
        },
      ],
    },
  });
  const blocks = storyBlocks(story);
  assert.equal(blocks[0].kind, "paragraph");
  if (blocks[0].kind === "paragraph")
    assert.deepEqual(blocks[0].parts[0], {
      text: "Source",
      marks: ["bold"],
      href: "https://example.com/report",
      sourceIds: [],
    });
  assert.equal(blocks[1].kind, "list");
  if (blocks[1].kind === "list") {
    assert.equal(blocks[1].ordered, true);
    assert.deepEqual(blocks[1].items[0][0].marks, ["underline"]);
  }
});

test("editor content rejects executable links", () => {
  assert.equal(
    storyInputSchema.safeParse({
      ...base,
      document: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Bad",
                marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
              },
            ],
          },
        ],
      },
    }).success,
    false,
  );
});
