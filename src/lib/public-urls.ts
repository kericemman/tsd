import { brand } from "@/modules/domain/brand";

function normalizedUrl(value: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL`);
  }
  if (!(url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1"))
    throw new Error(`${name} must use HTTPS outside localhost`);
  return url;
}

export function publicSiteUrl(): string {
  return normalizedUrl(process.env.PUBLIC_SITE_URL || brand.websiteUrl, "PUBLIC_SITE_URL").origin;
}

export function appUrl(): string {
  return normalizedUrl(process.env.APP_URL || publicSiteUrl(), "APP_URL").origin;
}
