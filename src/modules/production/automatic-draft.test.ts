import assert from "node:assert/strict";
import test from "node:test";
import { automaticDraftEnabled } from "./automatic-draft";

const enabled = {
  automationEnabled: true,
  globalPaused: false,
  paidAiExecutionEnabled: true,
  dailyAiBudgetCents: 100,
};

test("automatic drafting requires the explicit opt-in and funded unpaused policy", () => {
  assert.equal(automaticDraftEnabled(enabled, "true"), true);
  assert.equal(automaticDraftEnabled(enabled, undefined), false);
  assert.equal(automaticDraftEnabled({ ...enabled, globalPaused: true }, "true"), false);
  assert.equal(automaticDraftEnabled({ ...enabled, paidAiExecutionEnabled: false }, "true"), false);
  assert.equal(automaticDraftEnabled({ ...enabled, dailyAiBudgetCents: 0 }, "true"), false);
  assert.equal(automaticDraftEnabled({ ...enabled, automationEnabled: false }, "true"), false);
});
