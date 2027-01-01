import assert from "node:assert/strict";
import test from "node:test";
import { publicDestination, safePublicReturnTo } from "./navigation";

test("public account redirects reject external and newsroom destinations", () => {
  assert.equal(safePublicReturnTo("https://evil.example/"), "/premium/account");
  assert.equal(safePublicReturnTo("//evil.example/"), "/premium/account");
  assert.equal(safePublicReturnTo("/newsroom"), "/premium/account");
  assert.equal(safePublicReturnTo("/premium/account"), "/premium/account");
});

test("selected plan survives the public account journey without accepting arbitrary IDs", () => {
  assert.equal(
    publicDestination("/premium/account", "monthly-plan"),
    "/premium/account?plan=monthly-plan",
  );
  assert.equal(publicDestination("/premium/account", "../staff"), "/premium/account");
});
