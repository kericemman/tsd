import { createPublicKey, verify as verifySignature } from "node:crypto";

type GoogleJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type Discovery = { jwks_uri?: string };
type Claims = {
  iss?: string;
  aud?: string | string[];
  azp?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  nonce?: string;
  exp?: number;
  iat?: number;
};
type KeyCache = { expiresAt: number; keys: GoogleJwk[] };

let keyCache: KeyCache | undefined;

async function googleKeys(fetcher: typeof fetch): Promise<GoogleJwk[]> {
  if (keyCache && keyCache.expiresAt > Date.now()) return keyCache.keys;
  const discoveryResponse = await fetcher(
    "https://accounts.google.com/.well-known/openid-configuration",
    { cache: "no-store", signal: AbortSignal.timeout(10_000) },
  );
  if (!discoveryResponse.ok) throw new Error("GOOGLE_DISCOVERY_FAILED");
  const discovery = (await discoveryResponse.json()) as Discovery;
  if (!discovery.jwks_uri || new URL(discovery.jwks_uri).origin !== "https://www.googleapis.com")
    throw new Error("GOOGLE_JWKS_URI_INVALID");
  const keysResponse = await fetcher(discovery.jwks_uri, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!keysResponse.ok) throw new Error("GOOGLE_JWKS_FAILED");
  const document = (await keysResponse.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(document.keys) || document.keys.length === 0)
    throw new Error("GOOGLE_JWKS_EMPTY");
  const maxAge = Number(
    keysResponse.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 3600,
  );
  keyCache = {
    keys: document.keys,
    expiresAt: Date.now() + Math.max(60, Math.min(maxAge, 86_400)) * 1000,
  };
  return keyCache.keys;
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedAudience: string,
  expectedNonce: string,
  fetcher: typeof fetch = fetch,
): Promise<Claims | null> {
  try {
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== "RS256" || !header.kid) return null;
    const jwk = (await googleKeys(fetcher)).find(
      (key) => key.kid === header.kid && (!key.alg || key.alg === "RS256"),
    );
    if (!jwk) return null;
    const key = createPublicKey({ key: jwk, format: "jwk" });
    const verified = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      key,
      Buffer.from(parts[2], "base64url"),
    );
    if (!verified) return null;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Claims;
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (
      (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") ||
      !audiences.includes(expectedAudience) ||
      (audiences.length > 1 && claims.azp !== expectedAudience) ||
      claims.nonce !== expectedNonce ||
      typeof claims.exp !== "number" ||
      claims.exp <= now ||
      typeof claims.iat !== "number" ||
      claims.iat > now + 60 ||
      claims.iat < now - 600 ||
      claims.exp - claims.iat > 3600 ||
      !claims.sub ||
      !claims.email ||
      (claims.email_verified !== true && claims.email_verified !== "true")
    )
      return null;
    return claims;
  } catch {
    return null;
  }
}
