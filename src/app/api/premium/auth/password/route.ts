import { NextResponse } from "next/server";
import { sameOrigin } from "@/modules/newsroom/security";
import { signInWithPassword } from "@/modules/premium/auth-store";
import { premiumCookieName } from "@/modules/premium/auth";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
import { publicDestination, safePublicReturnTo } from "@/modules/premium/navigation";
import { premiumEmailSchema } from "@/modules/premium/auth-store";
import { clearLoginAttempts, consumeLoginAttempt } from "@/modules/newsroom/store";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const parsedEmail = premiumEmailSchema.safeParse(form.get("email"));
  const email = parsedEmail.success ? parsedEmail.data : "invalid";
  const password = form.get("password") ?? "";
  const back = new URLSearchParams({
    returnTo: safePublicReturnTo(form.get("returnTo")),
    error: "credentials",
    ...(form.get("plan") ? { plan: form.get("plan")! } : {}),
  });
  if (
    !email ||
    password.length < 1 ||
    password.length > 1024 ||
    !(await consumeLoginAttempt(`premium-password:${email}`))
  )
    return premiumRedirect(request, `/sign-in?${back}`);
  const result = parsedEmail.success ? await signInWithPassword(email, password) : null;
  if (!result) return premiumRedirect(request, `/sign-in?${back}`);
  await clearLoginAttempts(`premium-password:${email}`);
  const destination = publicDestination(form.get("returnTo"), form.get("plan"));
  const response = premiumRedirect(request, destination);
  response.cookies.set(premiumCookieName, result.sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
  return response;
}
