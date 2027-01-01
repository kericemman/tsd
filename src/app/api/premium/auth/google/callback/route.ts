import { NextResponse } from "next/server";
import { consumeOAuthState, signInWithGoogle } from "@/modules/premium/auth-store";
import { premiumCookieName } from "@/modules/premium/auth";
import { publicDestination } from "@/modules/premium/navigation";
import { verifyGoogleIdToken } from "@/modules/premium/google-oauth";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const fail = (error = "google", returnTo?: string, plan?: string) => {
    const failureUrl = new URL("/sign-in", request.url);
    failureUrl.searchParams.set("error", error);
    if (returnTo) failureUrl.searchParams.set("returnTo", returnTo);
    if (plan) failureUrl.searchParams.set("plan", plan);
    const response = NextResponse.redirect(failureUrl);
    response.cookies.set("tsd_google_state", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/premium/auth/google",
      maxAge: 0,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  const stateCookie = request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)tsd_google_state=([^;]+)/)?.[1];
  if (!state || state !== stateCookie) return fail();
  const saved = await consumeOAuthState(state);
  if (!saved) return fail();
  if (url.searchParams.get("error")) return fail("cancelled", saved.returnTo, saved.plan);
  const code = url.searchParams.get("code");
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!code || !clientId || !clientSecret) return fail("google", saved.returnTo, saved.plan);
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    `${process.env.APP_URL || "http://localhost:3000"}/api/premium/auth/google/callback`;
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: saved.codeVerifier,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) return fail("google", saved.returnTo, saved.plan);
  const token = (await tokenResponse.json()) as { id_token?: string };
  if (!token.id_token) return fail("google", saved.returnTo, saved.plan);
  const claims = await verifyGoogleIdToken(token.id_token, clientId, saved.nonce);
  if (!claims?.sub || !claims.email) return fail("google", saved.returnTo, saved.plan);
  const result = await signInWithGoogle(
    claims.sub,
    claims.email,
    claims.name ?? "",
    saved.registrationAcceptedAt,
  );
  if (!result) return fail("account", saved.returnTo, saved.plan);
  const destination = publicDestination(saved.returnTo, saved.plan);
  const response = NextResponse.redirect(new URL(destination, request.url));
  response.cookies.set(premiumCookieName, result.sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
  response.cookies.set("tsd_google_state", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/premium/auth/google",
    maxAge: 0,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
