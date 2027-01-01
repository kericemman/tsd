import assert from "node:assert/strict";
import test from "node:test";
import { canEdit, canTransition, isApprovingOwner } from "./policy";

test("only the owner can approve and publish", () => {
  assert.equal(canTransition("editor", "owner_review", "approved"), false);
  assert.equal(canTransition("writer", "approved", "published"), false);
  assert.equal(canTransition("super_admin", "owner_review", "approved"), true);
  assert.equal(canTransition("super_admin", "approved", "published"), true);
});

test("analysts and distribution managers cannot edit stories", () => {
  assert.equal(canEdit("analyst"), false);
  assert.equal(canEdit("distribution_manager"), false);
});

test("publication requires the same active owner who approved", () => {
  const owner = { id: "owner-1", name: "Owner", role: "super_admin" as const, active: true };
  assert.equal(isApprovingOwner("owner-1", owner), true);
  assert.equal(isApprovingOwner("owner-2", owner), false);
  assert.equal(isApprovingOwner(undefined, owner), false);
  assert.equal(isApprovingOwner("owner-1", { ...owner, active: false }), false);
});
