import { localRedirect } from "@/lib/local-redirect";
import { NextResponse } from "next/server";
import { z } from "zod";
import { staffCookieName } from "@/modules/newsroom/auth";
import {
  hashPassword,
  newSessionToken,
  clientAddress,
  sameOrigin,
  verifyPassword,
} from "@/modules/newsroom/security";
import {
  clearLoginAttempts,
  consumeLoginAttempt,
  createStaffSession,
  getStaffByEmail,
  recordSecurityEvent,
  revokeStaffSession,
  staffForSession,
} from "@/modules/newsroom/store";

export const dynamic = "force-dynamic";

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(1024) });
const dummyHash = hashPassword("unused-login-timing-placeholder");

export async function POST(request: Request) {
  if (!sameOrigin(request)) return localRedirect("/newsroom/sign-in?error=origin");
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/x-www-form-urlencoded"))
    return new Response("Invalid request", { status: 415 });
  const raw = await request.text();
  if (raw.length > 4_000) return new Response("Request too large", { status: 413 });
  const form = new URLSearchParams(raw);
  const parsed = loginSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  const failure = () => localRedirect("/newsroom/sign-in?error=credentials");
  if (!parsed.success) return failure();
  const email = parsed.data.email.toLowerCase().trim();
  // Counted per address and network, so one visitor cannot lock out the owner.
  const network = clientAddress(request.headers);
  const key = `staff:${network}:${email}`;
  let step = "check_login_limit";
  try {
    if (
      !(await consumeLoginAttempt(`staff-network:${network}`, 50)) ||
      !(await consumeLoginAttempt(key))
    )
      return localRedirect("/newsroom/sign-in?error=rate");
    step = "load_staff_account";
    const user = await getStaffByEmail(email);
    step = "verify_password";
    const matches = await verifyPassword(
      parsed.data.password,
      user?.passwordHash ?? (await dummyHash),
    );
    if (!user?.active || !matches) {
      step = "record_failed_sign_in";
      await recordSecurityEvent(email, "login_failure", user?.id);
      return failure();
    }
    step = "clear_login_limit";
    await clearLoginAttempts(key);
    step = "create_session";
    const token = newSessionToken();
    await createStaffSession(user.id, token);
    step = "record_successful_sign_in";
    await recordSecurityEvent(email, "login_success", user.id);
    const response = localRedirect(user.role === "super_admin" ? "/newsroom/daily" : "/newsroom");
    response.cookies.set(staffCookieName, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 12 * 60 * 60,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    const candidateCode =
      error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    const code = /^[A-Z0-9_]{1,40}$/i.test(candidateCode) ? candidateCode : "unknown";
    console.error("Newsroom sign-in dependency failed", { step, code });
    return localRedirect("/newsroom/sign-in?error=unavailable");
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const token = request.headers
    .get("cookie")
    ?.match(new RegExp(`(?:^|; )${staffCookieName}=([^;]+)`))?.[1];
  if (token) {
    const actor = await staffForSession(token);
    await revokeStaffSession(token);
    if (actor) await recordSecurityEvent("", "logout", actor.id);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(staffCookieName);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
