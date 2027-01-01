import { loadEnvConfig } from "@next/env";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { writeFile } from "node:fs/promises";
loadEnvConfig(process.cwd());
async function main() {
  const { getProductionJob } = await import("../src/modules/production/store");
  const { imageFromMetadata } = await import("../src/modules/production/media");
  const { publicAddress } = await import("../src/modules/collector/fetch");
  const job = await getProductionJob("484874c6-5ba9-4bc8-bc31-f364e43324f2");
  if (!job) throw new Error("STORY_NOT_FOUND");
  async function safe(url: string) {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.port || u.username || u.password || isIP(u.hostname))
      throw new Error("UNSAFE_URL");
    const addresses = await lookup(u.hostname, { all: true });
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw new Error("UNSAFE_HOST");
  }
  const results = [];
  for (const source of job.sourceSnapshots.slice(0, 5)) {
    const result: { source: string; publisher: string; image?: string; status: string } = {
      source: source.url,
      publisher: source.publisher,
      status: "unavailable",
    };
    try {
      let url =
        source.url ===
        "https://ict.go.ke/kenya-strengthens-youth-capacity-cybersecurity-through-next-gen-simulation"
          ? "https://ict.go.ke/index.php/kenya-strengthens-youth-capacity-cybersecurity-through-next-gen-simulation"
          : source.url;
      let response: Response | undefined;
      for (let i = 0; i < 4; i++) {
        await safe(url);
        response = await fetch(url, {
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
          headers: { Accept: "text/html", "User-Agent": "TechStoriesDailyMediaDiscovery/0.1" },
        });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get("location");
          await response.body?.cancel();
          if (!location) break;
          url = new URL(location, url).toString();
          continue;
        }
        break;
      }
      if (
        !response?.ok ||
        !response.body ||
        !(response.headers.get("content-type") ?? "").includes("text/html")
      ) {
        await response?.body?.cancel();
        result.status = "http_unavailable";
        results.push(result);
        continue;
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 500000) {
          await reader.cancel();
          throw new Error("PAGE_TOO_LARGE");
        }
        chunks.push(value);
      }
      const image = imageFromMetadata(Buffer.concat(chunks).toString("utf8"), url);
      if (image) {
        await safe(image);
        result.image = image;
        result.status = "candidate_rights_pending";
      } else result.status = "no_og_image";
    } catch (error) {
      result.status =
        error instanceof Error
          ? "source_error:" +
            error.name +
            ":" +
            (/^(UNSAFE_URL|UNSAFE_HOST|PAGE_TOO_LARGE)$/.test(error.message)
              ? error.message
              : ((error as NodeJS.ErrnoException).code ?? "fetch_failed"))
          : "source_error";
    }
    results.push(result);
  }
  const path = "/private/tmp/tsd-trial-source-media.json";
  await writeFile(path, JSON.stringify({ productionId: job.id, results }, null, 2), {
    mode: 0o600,
  });
  console.log(JSON.stringify({ path, results }));
  await (await import("mongoose")).default.disconnect();
}
main().catch(() => {
  process.exitCode = 1;
});
