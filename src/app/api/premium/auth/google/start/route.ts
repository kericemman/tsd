import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { sameOrigin } from "@/modules/newsroom/security";
import { premiumForm } from "@/modules/premium/http";
import { saveOAuthState } from "@/modules/premium/auth-store";
import { safePublicReturnTo } from "@/modules/premium/navigation";

export const dynamic = "force-dynamic";

async function startGoogle(
  request: Request,
  values: { returnTo?: string | null; plan?: string | null; registrationAcceptedAt?: string },
) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const failurePath = values.registrationAcceptedAt
    ? "/register?error=google"
    : "/sign-in?error=google";
  const plan = values.plan?.match(/^[a-z0-9-]{2,50}$/) ? values.plan : undefined;
  if (!clientId || !clientSecret) {
    const failureUrl = new URL(failurePath, request.url);
    failureUrl.searchParams.set("returnTo", safePublicReturnTo(values.returnTo));
    if (plan) failureUrl.searchParams.set("plan", plan);
    return NextResponse.redirect(failureUrl);
  }
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  await saveOAuthState(
    state,
    nonce,
    verifier,
    safePublicReturnTo(values.returnTo),
    plan,
    values.registrationAcceptedAt,
  );
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    new URL(
      "/api/premium/auth/google/callback",
      process.env.APP_URL || "http://localhost:3000",
    ).toString();
  const target = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  target.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  const response = NextResponse.redirect(target);
  response.cookies.set("tsd_google_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/premium/auth/google",
    maxAge: 600,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return startGoogle(request, { returnTo: params.get("returnTo"), plan: params.get("plan") });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const values = { returnTo: form.get("returnTo"), plan: form.get("plan") };
  if (process.env.PUBLIC_ACCOUNTS_OPEN !== "true" || form.get("terms") !== "yes") {
    const failureUrl = new URL("/register", request.url);
    failureUrl.searchParams.set(
      "error",
      process.env.PUBLIC_ACCOUNTS_OPEN !== "true" ? "closed" : "terms",
    );
    failureUrl.searchParams.set("returnTo", safePublicReturnTo(values.returnTo));
    if (values.plan?.match(/^[a-z0-9-]{2,50}$/)) failureUrl.searchParams.set("plan", values.plan);
    return NextResponse.redirect(failureUrl, { status: 303 });
  }
  return startGoogle(request, {
    ...values,
    registrationAcceptedAt: new Date().toISOString(),
  });
}
