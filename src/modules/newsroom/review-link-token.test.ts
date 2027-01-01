import assert from "node:assert/strict";
import test from "node:test";
import { issueReviewToken, verifyReviewToken } from "./review-link-token";

test("owner review tokens are signed, expire, and bind to story revision", () => {
  const previous = process.env.OWNER_REVIEW_LINK_SECRET;
  process.env.OWNER_REVIEW_LINK_SECRET = "a-review-link-secret-of-at-least-thirty-two-characters";
  try {
    const now = Date.now();
    const { token, payload } = issueReviewToken("11111111-1111-4111-8111-111111111111", 4, now);
    assert.equal(verifyReviewToken(token, now + 1000)?.revision, 4);
    assert.equal(verifyReviewToken(token, payload.expiresAt), null);
    const [body, signature] = token.split(".");
    assert.equal(verifyReviewToken(`${body.slice(0, -1)}X.${signature}`, now), null);
  } finally {
    if (previous === undefined) delete process.env.OWNER_REVIEW_LINK_SECRET;
    else process.env.OWNER_REVIEW_LINK_SECRET = previous;
  }
});
