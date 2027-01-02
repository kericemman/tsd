import { localRedirect } from "@/lib/local-redirect";
import { emailSchema, requestEmailSubscription } from "@/modules/email/store";
import { emailReady } from "@/modules/email/provider";
import { sendConfirmation } from "@/modules/email/messages";
import { clientAddress, sameOrigin } from "@/modules/newsroom/security";
import { consumeLoginAttempt } from "@/modules/newsroom/store";

export async function POST(request: Request) {
  if (process.env.EMAIL_SIGNUP_OPEN !== "true")
    return new Response("Email subscriptions are closed", { status: 503 });
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  if (!(request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded"))
    return new Response("Invalid request", { status: 415 });
  const raw = await request.text();
  if (raw.length > 4000) return new Response("Request too large", { status: 413 });
  const form = new URLSearchParams(raw);
  const destination = "/email/requested";
  if (form.get("website")) return localRedirect(destination);
  if (form.get("consent") !== "yes") return new Response("Consent is required", { status: 400 });
  const email = emailSchema.safeParse(form.get("email"));
  if (!email.success) return new Response("Enter a valid email address", { status: 400 });
  if (
    !(await consumeLoginAttempt(`email-signup-network:${clientAddress(request.headers)}`, 50)) ||
    !(await consumeLoginAttempt(`email-signup:${email.data}`))
  )
    return new Response("Try again later", { status: 429 });
  // The worker sends any confirmation that does not go out here.
  const ready = emailReady();
  const result = await requestEmailSubscription(
    email.data,
    new Date(Date.now() + (ready ? 10 * 60_000 : 0)),
  );
  if (ready && result.token && result.subscriberId)
    await sendConfirmation(result.subscriberId, email.data, result.token).catch((error: unknown) =>
      console.error("Confirmation email failed", error instanceof Error ? error.message : ""),
    );
  return localRedirect(destination);
}
