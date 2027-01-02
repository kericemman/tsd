import { assertPublicHttpsUrl } from "@/modules/collector/fetch";
import { youtubeVideoId } from "@/modules/publication/youtube";
import { publicSiteUrl } from "@/lib/public-urls";

export type SourceVideo = { videoId: string; title: string; attribution: string };
export type SourcePage = {
  text: string;
  picture?: { url: string; alt: string };
  videoIds: string[];
  /** Where readers can apply, for opportunities. */
  applyUrl?: string;
};

const named: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return named[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return decodeEntities(match?.[1] ?? match?.[2] ?? "").trim();
}

function httpsUrl(value: string, base: string): string | undefined {
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Reads the article text, lead picture and embedded YouTube videos from a news page. */
export function readSourcePage(html: string, pageUrl: string, maxText = 6000): SourcePage {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const key = (attribute(tag, "property") || attribute(tag, "name")).toLowerCase();
    const content = attribute(tag, "content");
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const articles = [...body.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/gi)].map(
    (match) => match[1],
  );
  const main = articles.sort((a, b) => b.length - a.length)[0] ?? body;
  const paragraphs: string[] = [];
  for (const match of main.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
    const text = decodeEntities(match[2].replace(/<[^>]*>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (text.length >= 40 && !paragraphs.includes(text)) paragraphs.push(text);
  }
  const videoIds: string[] = [];
  for (const [tag] of main.matchAll(/<iframe\b[^>]*>/gi)) {
    const source = attribute(tag, "src") || attribute(tag, "data-src");
    const url = source && httpsUrl(source, pageUrl);
    const id = url && youtubeVideoId(url);
    if (id && !videoIds.includes(id)) videoIds.push(id);
  }
  let applyUrl: string | undefined;
  const site = (url: string) => new URL(url).hostname.replace(/^www\./, "");
  for (const match of main.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a\s*>/gi)) {
    const label = decodeEntities(match[2].replace(/<[^>]*>/g, " "));
    const url = httpsUrl(attribute(match[1], "href"), pageUrl);
    if (applyUrl || !url || site(url) === site(pageUrl)) continue;
    if (/\b(apply|application|register|nominate)\b/i.test(label)) applyUrl = url;
  }
  const picture = meta.get("og:image") && httpsUrl(meta.get("og:image")!, pageUrl);
  return {
    text: paragraphs.join("\n").slice(0, maxText),
    picture: picture ? { url: picture, alt: meta.get("og:image:alt") ?? "" } : undefined,
    videoIds: videoIds.slice(0, 3),
    applyUrl,
  };
}

const agent = () => `TechStoriesDailyBot/0.1 (+${publicSiteUrl()})`;

/** Downloads over HTTPS from public addresses only, checking every redirect. */
export async function download(
  address: string,
  options: { accept: string; type: RegExp; maxBytes: number },
): Promise<{ bytes: Buffer; url: string }> {
  let url = address;
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHttpsUrl(url);
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { "User-Agent": agent(), Accept: options.accept },
    });
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      await response.body?.cancel();
      if (!next) throw new Error("BAD_REDIRECT");
      url = new URL(next, url).toString();
      continue;
    }
    if (!response.ok || !response.body) throw new Error(`HTTP_${response.status}`);
    if (!options.type.test(response.headers.get("content-type") ?? ""))
      throw new Error("UNEXPECTED_CONTENT_TYPE");
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > options.maxBytes) {
        await reader.cancel();
        throw new Error("DOWNLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
    return { bytes: Buffer.concat(chunks), url };
  }
  throw new Error("TOO_MANY_REDIRECTS");
}

export async function fetchSourcePage(url: string): Promise<SourcePage> {
  const page = await download(url, {
    accept: "text/html,application/xhtml+xml",
    type: /html/i,
    maxBytes: 3_000_000,
  });
  return readSourcePage(page.bytes.toString("utf8"), page.url);
}

/** YouTube's own title and channel name. A video that cannot be embedded has none. */
export async function fetchVideo(videoId: string): Promise<SourceVideo | null> {
  try {
    const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    const { bytes } = await download(`https://www.youtube.com/oembed?format=json&url=${watch}`, {
      accept: "application/json",
      type: /json/i,
      maxBytes: 100_000,
    });
    const data = JSON.parse(bytes.toString("utf8")) as { title?: unknown; author_name?: unknown };
    if (typeof data.title !== "string" || typeof data.author_name !== "string") return null;
    const title = data.title.trim().slice(0, 200);
    const attribution = data.author_name.trim().slice(0, 160);
    return title && attribution ? { videoId, title, attribution } : null;
  } catch {
    return null;
  }
}
