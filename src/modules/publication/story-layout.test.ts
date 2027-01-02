import assert from "node:assert/strict";
import test from "node:test";
import { layoutStory } from "./story-layout";
import type { ArticleBlock } from "./repository";

const heading = (id: string, text: string): ArticleBlock => ({
  kind: "heading",
  id,
  level: 2,
  text,
});
const paragraph = (id: string, text = "Some text."): ArticleBlock => ({
  kind: "paragraph",
  id,
  parts: [{ text }],
});
const ids = (blocks: ArticleBlock[]) => blocks.map((block) => block.id);

test("the two named sections move to their boxes and nothing is lost", () => {
  const layout = layoutStory([
    paragraph("a"),
    heading("h1", "Why it matters to you"),
    paragraph("b"),
    heading("h2", "What happens next"),
    paragraph("c"),
    heading("h3", "How well confirmed is this?"),
    paragraph("d"),
  ]);
  assert.deepEqual(ids(layout.matters), ["b"]);
  assert.deepEqual(ids(layout.body), ["a", "h2", "c"]);
  assert.deepEqual(ids(layout.confidence), ["d"]);
});

test("a long or only section stays in the story", () => {
  const long = [
    paragraph("a"),
    heading("h1", "Why it matters"),
    paragraph("b", "word ".repeat(120)),
  ];
  assert.deepEqual(ids(layoutStory(long).body), ["a", "h1", "b"]);
  const only = [heading("h1", "Why it matters"), paragraph("b")];
  assert.deepEqual(ids(layoutStory(only).body), ["h1", "b"]);
  assert.deepEqual(layoutStory([paragraph("a")]).matters, []);
});
