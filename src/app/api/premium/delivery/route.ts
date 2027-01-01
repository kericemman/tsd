import { sameOrigin } from "@/modules/newsroom/security";
import { premiumForm, premiumRedirect, premiumRequestUser } from "@/modules/premium/http";
import { setPremiumWhatsAppPaused, stopPremiumWhatsApp } from "@/modules/premium/store";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const user = await premiumRequestUser(request);
  if (!user) return premiumRedirect(request, "/premium/sign-in");
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const action = form.get("action");
  if (action !== "pause" && action !== "resume" && action !== "stop")
    return premiumRedirect(request, "/premium/account?error=delivery");
  const changed =
    action === "stop"
      ? await stopPremiumWhatsApp(user.id)
      : await setPremiumWhatsAppPaused(user.id, action === "pause");
  if (!changed) return premiumRedirect(request, "/premium/account?error=profile");
  return premiumRedirect(request, "/premium/account?saved=1");
}
