import { sameOrigin, tokenDigest } from "@/modules/newsroom/security";
import { consumeLoginAttempt } from "@/modules/newsroom/store";
import { createRegistration, premiumEmailSchema } from "@/modules/premium/auth-store";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
import { safePublicReturnTo } from "@/modules/premium/navigation";
import { emailProvider } from "@/modules/email/provider";
import { appUrl } from "@/lib/public-urls";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const email = premiumEmailSchema.safeParse(form.get("email"));
  const fullName = (form.get("fullName") ?? "").trim();
  const password = form.get("password") ?? "";
  const returnTo = safePublicReturnTo(form.get("returnTo"));
  const plan = form.get("plan")?.match(/^[a-z0-9-]{2,50}$/) ? form.get("plan")! : undefined;
  const formContext = new URLSearchParams({ returnTo, ...(plan ? { plan } : {}) });
  const failed = () => premiumRedirect(request, `/register?error=1&${formContext.toString()}`);
  if (
    process.env.PUBLIC_ACCOUNTS_OPEN !== "true" ||
    !email.success ||
    !fullName ||
    fullName.length > 100 ||
    password !== form.get("confirmPassword") ||
    password.length < 12 ||
    password.length > 1024 ||
    form.get("terms") !== "yes"
  )
    return failed();
  if (!(await consumeLoginAttempt(`premium-register:${email.data}`)))
    return premiumRedirect(request, `/register?sent=1&${formContext.toString()}`);
  const token = await createRegistration(
    email.data,
    fullName,
    password,
    new Date().toISOString(),
    returnTo,
    plan,
  );
  if (token) {
    const link = new URL("/premium/verify", appUrl());
    link.searchParams.set("registration", token);
    try {
      await emailProvider().send({
        to: email.data,
        subject: "Verify your Tech Stories Daily account",
        html: `<p>Confirm your email to finish creating your Tech Stories Daily account. This link expires in 30 minutes.</p><p><a href="${link}">Verify email</a></p><p>If you did not request this, you can ignore this email.</p>`,
        idempotencyKey: `premium-registration-${tokenDigest(token)}`,
      });
    } catch {
      return premiumRedirect(request, `/register?sent=1&${formContext.toString()}`);
    }
  }
  return premiumRedirect(request, `/register?sent=1&${formContext.toString()}`);
}
