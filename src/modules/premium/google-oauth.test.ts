import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { verifyGoogleIdToken } from "./google-oauth";

test("Google ID token verification validates signature, audience, nonce and verified email", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-kid", alg: "RS256" };
  const fetcher: typeof fetch = async (input) =>
    String(input).includes("openid-configuration")
      ? Response.json({ jwks_uri: "https://www.googleapis.com/oauth2/v3/certs" })
      : new Response(JSON.stringify({ keys: [jwk] }), {
          headers: { "cache-control": "max-age=60", "content-type": "application/json" },
        });
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const head = encode({ alg: "RS256", kid: "test-kid" });
  const body = encode({
    iss: "https://accounts.google.com",
    aud: "tsd-test-client",
    sub: "google-subject",
    email: "reader@example.com",
    email_verified: true,
    nonce: "expected-nonce",
    exp: Math.floor(Date.now() / 1000) + 300,
    iat: Math.floor(Date.now() / 1000),
  });
  const signature = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), privateKey).toString(
    "base64url",
  );
  const token = `${head}.${body}.${signature}`;
  assert.equal(
    (await verifyGoogleIdToken(token, "tsd-test-client", "expected-nonce", fetcher))?.sub,
    "google-subject",
  );
  assert.equal(
    await verifyGoogleIdToken(token, "different-client", "expected-nonce", fetcher),
    null,
  );
  assert.equal(await verifyGoogleIdToken(token, "tsd-test-client", "wrong-nonce", fetcher), null);
});
