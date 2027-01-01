import assert from "node:assert/strict";
import test from "node:test";
import { automationWindow } from "./schedule";

test("two-hour windows follow Nairobi midnight and remain stable within a window", () => {
  const a = automationWindow(new Date("2026-12-28T22:15:00Z"), 2);
  const b = automationWindow(new Date("2026-12-28T22:59:00Z"), 2);
  assert.equal(a.key, "2026-12-29-2-0");
  assert.equal(a.key, b.key);
  assert.equal(a.nextAt, "2026-12-28T23:00:00.000Z");
  assert.notEqual(a.key, automationWindow(new Date("2026-12-28T23:00:00Z"), 2).key);
});

test("invalid schedule intervals are rejected", () => {
  assert.throws(() => automationWindow(new Date(), 0));
  assert.throws(() => automationWindow(new Date(), 25));
});
