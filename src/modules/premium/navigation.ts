export function safePublicReturnTo(value?: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\"))
    return "/premium/account";
  try {
    const parsed = new URL(value, "https://techstoriesdaily.com");
    if (parsed.origin !== "https://techstoriesdaily.com" || parsed.pathname.startsWith("/newsroom"))
      return "/premium/account";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/premium/account";
  }
}

export function publicDestination(value?: string | null, plan?: string | null): string {
  const path = safePublicReturnTo(value);
  if (!plan || !/^[a-z0-9-]{2,50}$/.test(plan)) return path;
  const destination = new URL(path, "https://techstoriesdaily.com");
  destination.searchParams.set("plan", plan);
  return `${destination.pathname}${destination.search}${destination.hash}`;
}
