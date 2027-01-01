import { sameOrigin, tokenDigest } from "@/modules/newsroom/security";
import { consumeLoginAttempt } from "@/modules/newsroom/store";
import { createPasswordReset, premiumEmailSchema } from "@/modules/premium/auth-store";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
import { emailProvider } from "@/modules/email/provider";
import { appUrl } from "@/lib/public-urls";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const parsed = premiumEmailSchema.safeParse(form.get("email"));
  if (parsed.success && (await consumeLoginAttempt(`premium-reset:${parsed.data}`))) {
    const token = await createPasswordReset(parsed.data);
    if (token) {
      const link = new URL("/forgot-password", appUrl());
      link.searchParams.set("token", token);
      try {
        await emailProvider().send({
          to: parsed.data,
          subject: "Reset your Tech Stories Daily password",
          html: `<p>This single-use link expires in 30 minutes.</p><p><a href="${link}">Choose a new password</a></p>`,
          idempotencyKey: `premium-reset-${tokenDigest(token)}`,
        });
      } catch {
        // The response remains generic so provider errors cannot reveal account existence.
      }
    }
  }
  return premiumRedirect(request, "/forgot-password?sent=1");
}
