import assert from "node:assert/strict";
import test from "node:test";
import { slugFromHeadline } from "./slug";

test("headline slug handles punctuation, accents and repeated spaces", () => {
  assert.equal(
    slugFromHeadline("Kenya’s AI Start-ups: What’s Next?"),
    "kenyas-ai-start-ups-whats-next",
  );
  assert.equal(slugFromHeadline("  Café   Nairobi!  "), "cafe-nairobi");
});

test("headline slug stays within a practical URL length", () => {
  const slug = slugFromHeadline("A long headline ".repeat(20));
  assert.ok(slug.length <= 100);
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
});
