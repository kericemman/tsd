import assert from "node:assert/strict";
import test from "node:test";
import { actionMessage } from "./action-messages";

test("newsroom errors are explained in plain words", () => {
  assert.match(actionMessage("REVISION_CONFLICT", 409), /changed after you opened it/);
  assert.equal(actionMessage("FORBIDDEN", 403, { FORBIDDEN: "Ask the owner." }), "Ask the owner.");
  assert.match(actionMessage(undefined, 401), /signed out/);
});

test("rejected fields are named once, and an unknown code can still be traced", () => {
  assert.equal(
    actionMessage("INVALID_INPUT", 400, {}, ["headline", "headline", "slug"]),
    "Check these fields: headline, web address.",
  );
  assert.match(actionMessage("INVALID_INPUT", 400, {}, ["$"]), /Check what you filled in/);
  assert.match(actionMessage("STRANGE_THING", 500), /\(STRANGE_THING\)/);
});
