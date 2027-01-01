import {
  premiumEmailSchema,
  createPremiumLoginToken,
  premiumAccountExists,
} from "@/modules/premium/auth-store";
import { emailProvider } from "@/modules/email/provider";
import { consumeLoginAttempt } from "@/modules/newsroom/store";
import { sameOrigin, tokenDigest } from "@/modules/newsroom/security";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
import { appUrl } from "@/lib/public-urls";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  if (form.get("website")) return premiumRedirect(request, "/premium/sign-in?sent=1");
  const parsed = premiumEmailSchema.safeParse(form.get("email"));
  if (!parsed.success) return premiumRedirect(request, "/premium/sign-in?sent=1");
  const email = parsed.data;
  if (!(await consumeLoginAttempt(`premium-login:${email}`)))
    return premiumRedirect(request, "/premium/sign-in?sent=1");
  if (!(await premiumAccountExists(email)))
    return premiumRedirect(request, "/premium/sign-in?sent=1");
  const token = await createPremiumLoginToken(email);
  const link = new URL("/premium/verify", appUrl());
  link.searchParams.set("token", token);
  await emailProvider().send({
    to: email,
    subject: "Sign in to Tech Stories Daily Premium",
    html: `<p>Use this one-time link to sign in to Tech Stories Daily Premium. It expires in 15 minutes.</p><p><a href="${link.toString()}">Continue to Tech Stories Daily Premium</a></p><p>If you did not request it, ignore this email.</p>`,
    idempotencyKey: `premium-login-${tokenDigest(token)}`,
  });
  return premiumRedirect(request, "/premium/sign-in?sent=1");
}
