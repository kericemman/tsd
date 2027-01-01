import { premiumCookieName } from "@/modules/premium/auth";
import { revokePremiumSession } from "@/modules/premium/auth-store";
import { sameOrigin } from "@/modules/newsroom/security";
import { premiumRedirect, premiumSessionToken } from "@/modules/premium/http";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  await revokePremiumSession(premiumSessionToken(request));
  const response = premiumRedirect(request, "/");
  response.cookies.delete(premiumCookieName);
  return response;
}
