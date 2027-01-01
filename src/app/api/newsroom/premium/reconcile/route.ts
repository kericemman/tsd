import { localRedirect } from "@/lib/local-redirect";
import { staffMutation } from "@/modules/newsroom/http";
import { reconcilePendingPremiumPayments } from "@/modules/premium/reconcile";

export async function POST(request: Request) {
  const guard = await staffMutation(request);
  if (guard.error) return guard.error;
  if (guard.actor?.role !== "super_admin") return new Response("Forbidden", { status: 403 });
  const outcome = new URLSearchParams();
  try {
    const result = await reconcilePendingPremiumPayments();
    outcome.set("checked", String(result.checked));
    outcome.set("applied", String(result.applied));
    outcome.set("errors", String(result.errors));
  } catch {
    outcome.set("error", "1");
  }
  return localRedirect(`/newsroom/premium?${outcome}`);
}
