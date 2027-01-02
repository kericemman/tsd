import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { moveCitations } from "./editor-citations";

const schema = getSchema([StarterKit]);
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const state = () =>
  EditorState.create({
    doc: Node.fromJSON(schema, {
      type: "doc",
      content: [paragraph("One"), paragraph("Two"), paragraph("Three")],
    }),
  });
const citations = [
  { blockIndex: 0, sourceId: "a" },
  { blockIndex: 2, sourceId: "b" },
];
const at = (list: { blockIndex: number }[]) => list.map((item) => item.blockIndex);

test("a new paragraph pushes later citations along", () => {
  const before = state();
  const tr = before.tr.insert(5, schema.nodes.paragraph.create(null, schema.text("New")));
  assert.deepEqual(at(moveCitations(citations, [tr])), [0, 3]);
});

test("pressing Enter inside a cited paragraph keeps the first part cited", () => {
  const tr = state().tr.split(2);
  assert.deepEqual(at(moveCitations(citations, [tr])), [0, 3]);
});

test("deleting a paragraph drops its citation and pulls the rest up", () => {
  const tr = state().tr.delete(0, 5);
  assert.deepEqual(at(moveCitations(citations, [tr])), [1]);
});

test("typing and formatting leave citations alone", () => {
  const tr = state().tr.insertText("x", 1).setBlockType(1, 1, schema.nodes.heading, { level: 2 });
  assert.deepEqual(at(moveCitations(citations, [tr])), [0, 2]);
});
