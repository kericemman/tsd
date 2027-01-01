import assert from "node:assert/strict";
import test from "node:test";
import { blockPreview } from "./editor-preview";
import type { EditorDocument } from "./story";

test("empty TipTap blocks render a citation preview without crashing", () => {
  const emptyParagraph = { type: "paragraph" } as EditorDocument["content"][number];
  assert.equal(blockPreview(emptyParagraph), "Empty block");
  assert.equal(
    blockPreview({ type: "paragraph", content: [{ type: "text", text: "Reported fact" }] }),
    "Reported fact",
  );
});
