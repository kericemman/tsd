import assert from "node:assert/strict";
import test from "node:test";
import { publicFeatures } from "./features";

test("unbuilt and closed features are hidden from readers by default", () => {
  assert.deepEqual(publicFeatures({}), {
    brief: false,
    forYou: false,
    accounts: false,
    premium: false,
  });
});

test("Premium links need both open accounts and open checkout", () => {
  assert.equal(publicFeatures({ PREMIUM_CHECKOUT_OPEN: "true" }).premium, false);
  const open = publicFeatures({ PUBLIC_ACCOUNTS_OPEN: "true", PREMIUM_CHECKOUT_OPEN: "true" });
  assert.equal(open.accounts, true);
  assert.equal(open.premium, true);
});
