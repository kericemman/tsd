import assert from "node:assert/strict";
import test from "node:test";
import { editorialTextLimit } from "./editorial-voice";
import { editorialInstructions, editorialProfileInput } from "./editorial-profile";

test("editorial guidance preserves mandatory source and review standards", () => {
  const instructions = editorialInstructions({
    version: 1,
    guidance: "Use short paragraphs.",
    examples: "A clear explanation.",
  });
  assert.match(instructions, /Use short paragraphs/);
  assert.match(instructions, /never evidence/);
  assert.match(instructions, /Never invent/);
  assert.match(instructions, /human approval/);
});
test("editorial profile rejects oversized guidance and invalid versions", () => {
  assert.equal(
    editorialProfileInput.safeParse({ expectedVersion: -1, guidance: "", examples: "" }).success,
    false,
  );
  assert.equal(
    editorialProfileInput.safeParse({
      expectedVersion: 0,
      guidance: "x".repeat(editorialTextLimit + 1),
      examples: "",
    }).success,
    false,
  );
});
