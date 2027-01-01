import { sameOrigin } from "@/modules/newsroom/security";
import { premiumForm, premiumRedirect, premiumRequestUser } from "@/modules/premium/http";
import { preparePremiumCheckout } from "@/modules/premium/store";

export async function POST(request: Request) {
  if (process.env.PREMIUM_CHECKOUT_OPEN !== "true")
    return new Response("Unavailable", { status: 404 });
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const user = await premiumRequestUser(request);
  if (!user) return premiumRedirect(request, "/premium/sign-in");
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const planId = form.get("planId");
  if (!planId || !/^[a-z0-9-]{2,50}$/.test(planId))
    return premiumRedirect(request, "/premium/account?error=plan");
  try {
    const checkout = await preparePremiumCheckout(user.id, planId);
    const destination = new URL(checkout.authorizationUrl);
    if (destination.protocol !== "https:" || !/(^|\.)paystack\.com$/.test(destination.hostname))
      throw new Error("Invalid payment URL");
    return Response.redirect(destination, 303);
  } catch {
    return premiumRedirect(request, "/premium/account?error=checkout");
  }
}
