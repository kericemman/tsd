import { sameOrigin } from "@/modules/newsroom/security";
import { premiumRequestUser, premiumForm, premiumRedirect } from "@/modules/premium/http";
import { setPremiumPassword } from "@/modules/premium/auth-store";

export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const user = await premiumRequestUser(request);
  if (!user) return premiumRedirect(request, "/sign-in");
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const password = form.get("password") ?? "";
  if (password.length < 12 || password.length > 1024 || password !== form.get("confirmPassword"))
    return premiumRedirect(request, "/premium/account?password=invalid");
  const success = await setPremiumPassword(
    user.id,
    password,
    form.get("currentPassword") ?? undefined,
  );
  return premiumRedirect(
    request,
    success ? "/premium/account?password=saved" : "/premium/account?password=incorrect",
  );
}
