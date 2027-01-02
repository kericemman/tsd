import assert from "node:assert/strict";
import test from "node:test";
import { categoryLabel, pictureLine, storyTypeLabel, wasUpdatedLater } from "./presentation";

test("readers see section and type names instead of stored values", () => {
  assert.equal(categoryLabel("kenya"), "Kenya Tech");
  assert.equal(storyTypeLabel("product_update", "ai"), "Product update");
  assert.equal(storyTypeLabel("news", "ai"), undefined);
  assert.equal(storyTypeLabel("explainer", "explainers"), undefined);
  assert.equal(storyTypeLabel("explainer", "ai"), "Explainer");
});

test("an update is shown only when it falls on a later day in Nairobi", () => {
  assert.equal(wasUpdatedLater("2026-12-30T07:00:00Z", "2026-12-30T07:05:00Z"), false);
  // 21:30 UTC is already the next day in Nairobi.
  assert.equal(wasUpdatedLater("2026-12-30T07:00:00Z", "2026-12-30T21:30:00Z"), true);
  assert.equal(wasUpdatedLater("2026-12-30T07:00:00Z", "2026-12-28T07:00:00Z"), false);
  assert.equal(wasUpdatedLater("2026-12-30T07:00:00Z"), false);
});

test("readers see Illustration instead of the AI label, once", () => {
  assert.equal(
    pictureLine("AI-generated illustration", "AI-generated illustration · Tech Stories Daily"),
    "Illustration · Tech Stories Daily",
  );
  assert.equal(pictureLine("The new office", "Safaricom"), "The new office · Safaricom");
  assert.equal(
    pictureLine("AI-generated images on a phone", "Reuters"),
    "AI-generated images on a phone · Reuters",
  );
  assert.equal(pictureLine("The new office"), "The new office");
});
