import { sameOrigin } from "@/modules/newsroom/security";
import { consumePasswordReset } from "@/modules/premium/auth-store";
import { premiumForm, premiumRedirect } from "@/modules/premium/http";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response("Invalid origin", { status: 403 });
  const form = await premiumForm(request);
  if (!form) return new Response("Invalid form", { status: 400 });
  const password = form.get("password") ?? "";
  if (password.length < 12 || password !== form.get("confirmPassword"))
    return premiumRedirect(
      request,
      `/forgot-password?token=${encodeURIComponent(form.get("token") ?? "")}`,
    );
  return premiumRedirect(
    request,
    (await consumePasswordReset(form.get("token") ?? "", password))
      ? "/forgot-password?reset=1"
      : "/forgot-password?expired=1",
  );
}
