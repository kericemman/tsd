import { NextResponse } from "next/server";
import { localRedirect } from "@/lib/local-redirect";
import { sendConfirmation, sendPreferencesLink } from "@/modules/email/messages";
import { formFields, signupSchema } from "@/modules/email/preferences";
import { emailReady } from "@/modules/email/provider";
import { requestEmailSubscription } from "@/modules/email/store";
import { clientAddress, sameOrigin } from "@/modules/newsroom/security";
import { consumeLoginAttempt } from "@/modules/newsroom/store";

const destination = "/email/requested";

export async function POST(request: Request) {
  // The form asks for JSON. A plain form post still gets a normal page.
  const json = (request.headers.get("accept") ?? "").includes("application/json");
  const refuse = (status: number, error: string, field?: string) =>
    json ? NextResponse.json({ error, field }, { status }) : new Response(error, { status });
  const done = () => (json ? NextResponse.json({ next: destination }) : localRedirect(destination));

  if (process.env.EMAIL_SIGNUP_OPEN !== "true")
    return refuse(503, "Newsletter signup is closed right now.");
  if (!sameOrigin(request)) return refuse(403, "Open the form on our website and try again.");
  if (!(request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded"))
    return refuse(415, "Invalid request");
  const raw = await request.text();
  if (raw.length > 4000) return refuse(413, "Request too large");
  const form = new URLSearchParams(raw);
  if (form.get("website")) return done();
  const input = signupSchema.safeParse(formFields(form));
  if (!input.success) {
    const [issue] = input.error.issues;
    return refuse(400, issue.message, String(issue.path[0]));
  }
  const { email } = input.data;
  if (
    !(await consumeLoginAttempt(`email-signup-network:${clientAddress(request.headers)}`, 50)) ||
    !(await consumeLoginAttempt(`email-signup:${email}`))
  )
    return refuse(429, "Too many tries. Wait 15 minutes and try again.");
  // The worker sends any email that does not go out here.
  const ready = emailReady();
  const result = await requestEmailSubscription(
    email,
    input.data,
    new Date(Date.now() + (ready ? 10 * 60_000 : 0)),
  );
  if (ready && result.subscriberId) {
    const sending = result.token
      ? sendConfirmation(result.subscriberId, email, result.token)
      : sendPreferencesLink(result.subscriberId, email);
    await sending.catch((error: unknown) =>
      console.error("Signup email failed", error instanceof Error ? error.message : ""),
    );
  }
  return done();
}
