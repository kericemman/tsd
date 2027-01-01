import { z } from "zod";

export function youtubeVideoId(value: string): string | null {
  const id = /^[A-Za-z0-9_-]{11}$/;
  if (id.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname.toLowerCase();
    const candidate =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : ["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"].includes(
              host,
            )
          ? url.pathname === "/watch"
            ? url.searchParams.get("v")
            : /^\/(?:embed|shorts)\/([^/]+)$/.exec(url.pathname)?.[1]
          : null;
    return candidate && id.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export const youtubeBlockAttrs = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().trim().min(1).max(200),
  attribution: z.string().trim().min(1).max(160),
});
