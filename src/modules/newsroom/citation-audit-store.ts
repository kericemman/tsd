import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { StaffActor } from "./policy";
import { buildCitationAudit, type CitationAudit } from "./citation-audit";
import { getNewsroomStory } from "./store";

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const audits = db.collection<CitationAudit>("storyCitationAudits");
  await audits.createIndex({ storyId: 1, revision: -1 });
  return audits;
}

function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const parts = address.split(".").map(Number);
    return !(
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      parts[0] >= 224 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    );
  }
  const normalized = address.toLowerCase();
  return !(
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb") ||
    normalized.startsWith("::ffff:")
  );
}

async function checkSourceUrl(url: string): Promise<{ reachable: boolean | null; detail: string }> {
  try {
    let current = new URL(url);
    for (let redirect = 0; redirect < 4; redirect++) {
      if (current.protocol !== "https:" || current.port || isIP(current.hostname))
        return { reachable: null, detail: "Only public HTTPS hosts are checked" };
      const addresses = await lookup(current.hostname, { all: true });
      if (!addresses.length || addresses.some((item) => !publicAddress(item.address)))
        return { reachable: null, detail: "Host did not resolve to public addresses" };
      const response = await fetch(current, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) return { reachable: false, detail: `HTTP ${response.status}` };
        current = new URL(location, current);
        continue;
      }
      if (response.ok) return { reachable: true, detail: `HTTP ${response.status}` };
      if ([403, 405].includes(response.status))
        return {
          reachable: null,
          detail: `HEAD returned HTTP ${response.status}; manual review needed`,
        };
      return { reachable: false, detail: `HTTP ${response.status}` };
    }
    return { reachable: null, detail: "Too many redirects" };
  } catch (error) {
    return {
      reachable: null,
      detail: error instanceof Error ? error.message.slice(0, 140) : "Network check failed",
    };
  }
}

export async function getCurrentCitationAudit(storyId: string): Promise<CitationAudit | null> {
  const story = await getNewsroomStory(storyId);
  if (!story) return null;
  return (await collection()).findOne(
    { storyId, revision: story.revision },
    { sort: { createdAt: -1 }, projection: { _id: 0 } },
  );
}

/** Recheck the current revision using previously observed source availability. */
export async function prepareRevisionCitationAudit(storyId: string, revision: number) {
  const story = await getNewsroomStory(storyId);
  if (!story || story.revision !== revision) throw new Error("REVISION_CONFLICT");
  const audits = await collection();
  const existing = await audits.findOne({ storyId, revision }, { projection: { _id: 0 } });
  if (existing) return existing;
  const previous = await audits.findOne(
    { storyId, revision: { $lt: revision } },
    { sort: { revision: -1 } },
  );
  const checks = story.sources.map((source) => {
    const prior = previous?.sources.find(
      (item) => item.id === source.id && item.url === source.url,
    );
    return {
      id: source.id,
      reachable: prior?.reachable ?? null,
      detail: prior
        ? "Previous revision source check; reconfirm during editorial review."
        : "Source availability requires review.",
    };
  });
  const report = buildCitationAudit(story, "system:revision", checks);
  await audits.insertOne(report);
  return report;
}

export async function runCitationAudit(
  storyId: string,
  actor: StaffActor,
  assistance?: { kind: "citation_assistance" },
): Promise<CitationAudit> {
  if (!actor.active || !["super_admin", "editor", "researcher"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const story = await getNewsroomStory(storyId);
  if (!story) throw new Error("NOT_FOUND");
  const checks = await Promise.all(
    story.sources.map(async (source) => ({ id: source.id, ...(await checkSourceUrl(source.url)) })),
  );
  const latest = await getNewsroomStory(storyId);
  if (!latest || latest.revision !== story.revision) throw new Error("REVISION_CONFLICT");
  const report = buildCitationAudit(
    story,
    assistance ? "system:citation-assistance" : actor.id,
    checks,
  );
  await (await collection()).insertOne({ ...report });
  return report;
}
