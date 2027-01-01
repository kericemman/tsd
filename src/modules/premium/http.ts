import { localRedirect } from "@/lib/local-redirect";
import { premiumCookieName } from "./auth";
import { premiumUserForSession } from "./auth-store";

export function premiumSessionToken(request: Request): string | undefined {
  return request.headers
    .get("cookie")
    ?.match(new RegExp(`(?:^|;\\s*)${premiumCookieName}=([^;]+)`))?.[1];
}

export async function premiumRequestUser(request: Request) {
  return premiumUserForSession(premiumSessionToken(request));
}

export function premiumRedirect(_request: Request, path: string) {
  const response = localRedirect(path);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function premiumForm(request: Request): Promise<URLSearchParams | null> {
  if (!(request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded"))
    return null;
  const body = await request.text();
  return body.length <= 8_000 ? new URLSearchParams(body) : null;
}
