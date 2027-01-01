import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const referenceSchema = z.string().regex(/^[A-Za-z0-9.=-]{4,120}$/);
const verifiedSchema = z.object({
  status: z.literal(true),
  data: z
    .object({
      reference: referenceSchema,
      status: z.string(),
      amount: z.number().int().nonnegative(),
      currency: z.string().length(3),
      paid_at: z.string().nullable().optional(),
      id: z.number().int().optional(),
    })
    .passthrough(),
});
export type VerifiedPaystackTransaction = z.infer<typeof verifiedSchema>["data"];

function secret(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  return key;
}

export function validPaystackSignature(rawBody: string, suppliedHex: string | null): boolean {
  if (!suppliedHex || !/^[a-f0-9]{128}$/i.test(suppliedHex)) return false;
  const expected = createHmac("sha512", secret()).update(rawBody).digest();
  const supplied = Buffer.from(suppliedHex, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function verifyPaystackTransaction(
  reference: string,
): Promise<VerifiedPaystackTransaction> {
  const safeReference = referenceSchema.parse(reference);
  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(safeReference)}`,
    {
      headers: { Authorization: `Bearer ${secret()}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error("PAYSTACK_VERIFY_FAILED");
  const verified = verifiedSchema.parse(await response.json());
  if (verified.data.reference !== safeReference) throw new Error("PAYSTACK_REFERENCE_MISMATCH");
  return verified.data;
}

export async function initializePaystackTransaction(input: {
  email: string;
  amountMinor: number;
  reference: string;
  callbackUrl: string;
}): Promise<{ authorizationUrl: string; accessCode: string }> {
  referenceSchema.parse(input.reference);
  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: z.email().parse(input.email),
      amount: input.amountMinor,
      currency: "KES",
      reference: input.reference,
      callback_url: z.url().parse(input.callbackUrl),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("PAYSTACK_INITIALIZE_FAILED");
  const result = z
    .object({
      status: z.literal(true),
      data: z.object({
        authorization_url: z.url(),
        access_code: z.string().min(1),
        reference: referenceSchema,
      }),
    })
    .parse(await response.json());
  if (result.data.reference !== input.reference) throw new Error("PAYSTACK_REFERENCE_MISMATCH");
  return { authorizationUrl: result.data.authorization_url, accessCode: result.data.access_code };
}
