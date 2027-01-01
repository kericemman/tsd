import assert from "node:assert/strict";
import test from "node:test";
import { localRedirect } from "./local-redirect";

test("local redirects stay relative so a proxy's internal address never leaks", () => {
  const response = localRedirect("/newsroom/sign-in?error=rate");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/newsroom/sign-in?error=rate");
});

test("local redirects refuse other hosts", () => {
  for (const path of ["//evil.example", "/\\evil.example", "https://evil.example", "newsroom"])
    assert.throws(() => localRedirect(path));
});
