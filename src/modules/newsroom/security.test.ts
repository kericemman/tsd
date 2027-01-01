import assert from "node:assert/strict";
import test from "node:test";
import {
  clientAddress,
  hashPassword,
  newSessionToken,
  sameOrigin,
  tokenDigest,
  verifyPassword,
} from "./security";

test("password hashes and session tokens do not expose secrets", async () => {
  const hash = await hashPassword("a-long-staff-passphrase");
  assert.equal(await verifyPassword("a-long-staff-passphrase", hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
  const token = newSessionToken();
  assert.notEqual(token, tokenDigest(token));
});

test("mutations require the request origin", () => {
  assert.equal(
    sameOrigin(
      new Request("https://techstoriesdaily.com/api/newsroom", {
        headers: { origin: "https://techstoriesdaily.com" },
      }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("https://techstoriesdaily.com/api/newsroom", {
        headers: { origin: "https://other.example" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: {
          referer: "http://localhost:3000/newsroom/sign-in",
          "sec-fetch-site": "same-origin",
        },
      }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: {
          referer: "http://other.example/newsroom/sign-in",
          "sec-fetch-site": "cross-site",
        },
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: {
          origin: "null",
          referer: "http://localhost:3000/newsroom/sign-in",
          "sec-fetch-site": "same-origin",
        },
      }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: { origin: "null", "sec-fetch-site": "same-origin" },
      }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: {
          origin: "http://127.0.0.1:3000",
          host: "127.0.0.1:3000",
          "x-forwarded-proto": "https",
        },
      }),
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: { origin: "http://other.example", "sec-fetch-site": "same-origin" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3218/api/newsroom/session", {
        headers: {
          host: "127.0.0.1:3218",
          origin: "http://127.0.0.1:3218",
        },
      }),
      "development",
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("https://techstoriesdaily.com/api/newsroom", {
        headers: { origin: "https://techstoriesdaily.com" },
      }),
      "production",
    ),
    true,
  );
  assert.equal(
    sameOrigin(
      new Request("https://techstoriesdaily.com/api/newsroom", {
        headers: { origin: "null", "sec-fetch-site": "same-origin" },
      }),
      "production",
    ),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("http://localhost:3000/api/newsroom", {
        headers: { origin: "http://127.0.0.1:3000" },
      }),
      "production",
    ),
    false,
  );
});

test("the client address comes only from a valid proxy header", () => {
  assert.equal(clientAddress(new Headers({ "x-real-ip": "203.0.113.10" })), "203.0.113.10");
  assert.equal(clientAddress(new Headers({ "x-real-ip": "not an address" })), "unknown");
  assert.equal(clientAddress(new Headers({ "x-forwarded-for": "203.0.113.10" })), "unknown");
});
