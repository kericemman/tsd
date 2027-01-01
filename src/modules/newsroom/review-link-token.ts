import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const payloadSchema = z.object({
  storyId: z.uuid(),
  revision: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
});
export type ReviewLinkPayload = z.infer<typeof payloadSchema>;

function secret(): string {
  const value = process.env.OWNER_REVIEW_LINK_SECRET;
  if (!value || value.length < 32)
    throw new Error("OWNER_REVIEW_LINK_SECRET must be configured with at least 32 characters");
  return value;
}

export function issueReviewToken(
  storyId: string,
  revision: number,
  now = Date.now(),
): { token: string; payload: ReviewLinkPayload } {
  const payload = payloadSchema.parse({
    storyId,
    revision,
    expiresAt: now + 30 * 60_000,
    nonce: randomBytes(24).toString("base64url"),
  });
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret()).update(body).digest("base64url");
  return { token: `${body}.${signature}`, payload };
}

export function verifyReviewToken(token: string, now = Date.now()): ReviewLinkPayload | null {
  if (token.length > 1000) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) return null;
  const expected = createHmac("sha256", secret()).update(body).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const payload = payloadSchema.parse(
      JSON.parse(Buffer.from(body, "base64url").toString("utf8")),
    );
    return payload.expiresAt > now ? payload : null;
  } catch {
    return null;
  }
}
