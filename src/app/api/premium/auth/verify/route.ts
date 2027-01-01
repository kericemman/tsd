import { premiumCookieName } from "@/modules/premium/auth";
import { consumePremiumLoginToken, consumeRegistration } from "@/modules/premium/auth-store";
import { sameOrigin } from "@/modules/newsroom/security";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
import { publicDestination } from "@/modules/premium/navigation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const registrationToken = form.get("registration");
  const result = registrationToken
    ? await consumeRegistration(registrationToken)
    : await consumePremiumLoginToken(form.get("token") ?? "");
  if (!result) return premiumRedirect(request, "/premium/sign-in?error=expired");
  const registrationResult = result as typeof result & { returnTo?: unknown; plan?: unknown };
  const destination =
    typeof registrationResult.returnTo === "string"
      ? publicDestination(
          registrationResult.returnTo,
          typeof registrationResult.plan === "string" ? registrationResult.plan : undefined,
        )
      : "/premium/account";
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
