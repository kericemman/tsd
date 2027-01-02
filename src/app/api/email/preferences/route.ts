import { NextResponse } from "next/server";
import { localRedirect } from "@/lib/local-redirect";
import { formFields, preferencesSchema } from "@/modules/email/preferences";
import { savePreferences } from "@/modules/email/store";
import { sameOrigin } from "@/modules/newsroom/security";

const destination = "/email/preferences/saved";

/** The signed token from the subscriber's own email is the proof that they may change this. */
export async function POST(request: Request) {
  const json = (request.headers.get("accept") ?? "").includes("application/json");
  const refuse = (status: number, error: string, field?: string) =>
    json ? NextResponse.json({ error, field }, { status }) : new Response(error, { status });
  if (!sameOrigin(request)) return refuse(403, "Open the link in your email and try again.");
  const raw = await request.text();
  if (raw.length > 4000) return refuse(413, "Request too large");
  const form = new URLSearchParams(raw);
  const input = preferencesSchema.safeParse(formFields(form));
  if (!input.success) {
    const [issue] = input.error.issues;
    return refuse(400, issue.message, String(issue.path[0]));
  }
  const saved = await savePreferences(form.get("token") ?? "", input.data).catch(() => false);
  if (!saved) return refuse(400, "This link does not work. Use the link in your newest email.");
  return json ? NextResponse.json({ next: destination }) : localRedirect(destination);
}
