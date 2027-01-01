import { unsubscribeEmail } from "@/modules/email/store";

/**
 * The unsubscribe button that Gmail and other mail apps show. They send this request themselves,
 * so it has no matching origin. The signed token in the address is the proof.
 */
export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  try {
    await unsubscribeEmail(token);
  } catch {
    return new Response("Unavailable", { status: 503 });
  }
  return new Response("Unsubscribed");
}
