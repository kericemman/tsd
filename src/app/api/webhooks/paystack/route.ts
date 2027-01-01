import { z } from "zod";
import { applyVerifiedPremiumPayment } from "@/modules/premium/store";
import { validPaystackSignature, verifyPaystackTransaction } from "@/modules/premium/paystack";

const eventSchema = z
  .object({ event: z.string(), data: z.object({ reference: z.string() }).passthrough() })
  .passthrough();

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return Response.json({ code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
  try {
    if (!validPaystackSignature(raw, request.headers.get("x-paystack-signature")))
      return Response.json({ code: "INVALID_SIGNATURE" }, { status: 401 });
    const event = eventSchema.parse(JSON.parse(raw));
    if (event.event !== "charge.success")
      return Response.json({ received: true }, { headers: { "Cache-Control": "no-store" } });
    const verified = await verifyPaystackTransaction(event.data.reference);
    if (verified.status !== "success") throw new Error("PAYMENT_NOT_CONFIRMED");
    await applyVerifiedPremiumPayment(verified);
    return Response.json({ received: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return Response.json({ code: "INVALID_EVENT" }, { status: 400 });
    return Response.json({ code: "VERIFY_UNAVAILABLE" }, { status: 503 });
  }
}
