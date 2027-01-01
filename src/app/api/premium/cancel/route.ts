import { sameOrigin } from "@/modules/newsroom/security";
import { premiumRedirect, premiumRequestUser } from "@/modules/premium/http";
import { cancelPremiumAtPeriodEnd } from "@/modules/premium/store";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const user = await premiumRequestUser(request);
  if (!user) return premiumRedirect(request, "/premium/sign-in");
  const canceled = await cancelPremiumAtPeriodEnd(user.id);
  return premiumRedirect(
    request,
    canceled ? "/premium/account?saved=1" : "/premium/account?error=cancel",
  );
}
