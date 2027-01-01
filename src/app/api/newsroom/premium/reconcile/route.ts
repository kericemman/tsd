import { staffMutation } from "@/modules/newsroom/http";
import { reconcilePendingPremiumPayments } from "@/modules/premium/reconcile";

export async function POST(request: Request) {
  const guard = await staffMutation(request);
  if (guard.error) return guard.error;
  if (guard.actor?.role !== "super_admin") return new Response("Forbidden", { status: 403 });
  const destination = new URL("/newsroom/premium", request.url);
  try {
    const result = await reconcilePendingPremiumPayments();
    destination.searchParams.set("checked", String(result.checked));
    destination.searchParams.set("applied", String(result.applied));
    destination.searchParams.set("errors", String(result.errors));
  } catch {
    destination.searchParams.set("error", "1");
  }
  return Response.redirect(destination, 303);
}
