import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { publicAddress } from "@/modules/collector/fetch";
import type { StaffActor } from "@/modules/newsroom/policy";
import {
  imageFromMetadata,
  articleImageCandidates,
  mediaCandidateSchema,
  mediaPackHash,
  mediaPackSchema,
  mediaReadiness,
  newMediaPack,
  type MediaCandidate,
  type MediaPack,
} from "./media";
import { getProductionResearch } from "./research-agent";
import { getProductionJob, transitionProductionJob } from "./store";
import { stageInputHash, stageOutputSchema } from "./workflow";

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const packs = db.collection<MediaPack>("storyMediaPacks");
  await packs.createIndex({ jobId: 1 }, { unique: true });
  return packs;
}

async function publicHttps(value: string): Promise<void> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password || isIP(url.hostname))
    throw new Error("UNSAFE_MEDIA_URL");
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address)))
    throw new Error("UNSAFE_MEDIA_HOST");
}

async function sourceImages(
  pageUrl: string,
): Promise<{ url: string; method: "official_page_metadata" | "official_article_image" }[]> {
  let current = pageUrl;
  let response: Response | undefined;
  for (let redirect = 0; redirect < 4; redirect++) {
    await publicHttps(current);
    response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "text/html", "User-Agent": "TechStoriesDailyMediaDiscovery/0.1" },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return [];
      current = new URL(location, current).toString();
      continue;
    }
    break;
  }
  if (
    !response ||
    !response.ok ||
    !(response.headers.get("content-type") ?? "").includes("text/html")
  )
    return [];
  if (Number(response.headers.get("content-length")) > 500_000) return [];
  if (!response.body) return [];
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 500_000) {
      await reader.cancel();
      return [];
    }
    chunks.push(value);
  }
  const html = Buffer.concat(chunks).toString("utf8");
  const metadata = imageFromMetadata(html, current);
  const candidates = [
    ...(metadata ? [{ url: metadata, method: "official_page_metadata" as const }] : []),
    ...articleImageCandidates(html, current).map((url) => ({
      url,
      method: "official_article_image" as const,
    })),
  ];
  const safe: typeof candidates = [];
  for (const candidate of candidates) {
    if (safe.some((item) => item.url === candidate.url)) continue;
    try {
      await publicHttps(candidate.url);
      safe.push(candidate);
    } catch {
      /* Skip unsafe hosts. */
    }
  }
  return safe.slice(0, 5);
}

export async function getMediaPack(jobId: string): Promise<MediaPack | null> {
  const record = await (await collection()).findOne({ jobId });
  return record ? mediaPackSchema.parse(record) : null;
}

/** Reuse an independently approved alternative, leaving new discoveries for rights review. */
export async function reuseApprovedRevisionMedia(jobId: string): Promise<void> {
  const job = await getProductionJob(jobId);
  const request = job?.revisionRequests?.at(-1);
  const pack = await getMediaPack(jobId);
  if (
    !job ||
    job.stage !== "media_discovery" ||
    job.state !== "queued" ||
    !request ||
    !pack ||
    pack.sourceFingerprint !== job.sourceFingerprint
  )
    return;
  let current = pack;
  if (!pack.candidates.some((candidate) => candidate.rightsStatus === "approved")) {
    const actor = await (await import("@/modules/newsroom/store")).getStaffById(request.actorId);
    if (!actor || !["editor", "super_admin"].includes(actor.role)) return;
    current = await discoverOfficialMedia(jobId, actor);
  }
  const alternative = current.candidates.find(
    (candidate) =>
      candidate.rightsStatus === "approved" &&
      candidate.reviewedBy &&
      candidate.credit &&
      (candidate.permissionBasis?.length ?? 0) >= 10,
  );
  if (!alternative) return; // Discovery can find candidates, but rights require a human.
  const actor = await (
    await import("@/modules/newsroom/store")
  ).getStaffById(alternative.reviewedBy!);
  if (!actor || !["editor", "super_admin"].includes(actor.role)) return;
  const next = mediaPackSchema.parse({
    ...current,
    status: "collecting",
    decision: "selected",
    selectedCandidateId: alternative.id,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  });
  const result = await (await collection()).replaceOne({ jobId, version: current.version }, next);
  if (!result.matchedCount) return;
  // A previous rights approval can be reused; selection is recorded as a system action.
  await completeMediaDiscovery(jobId, actor, { reuseApproved: true });
}

export async function discoverOfficialMedia(jobId: string, actor: StaffActor): Promise<MediaPack> {
  if (!actor.active || !["super_admin", "editor", "researcher"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(jobId);
  if (!job) throw new Error("NOT_FOUND");
  if (job.stage !== "media_discovery" || job.state !== "queued")
    throw new Error("MEDIA_STAGE_UNAVAILABLE");
  if (!(await getProductionResearch(jobId))) throw new Error("RESEARCH_NOT_READY");
  const existing = await getMediaPack(jobId);
  if (existing?.status === "ready") return existing;
  const findings: MediaCandidate[] = [];
  for (const source of job.sourceSnapshots.slice(0, 5)) {
    try {
      for (const image of await sourceImages(source.url)) {
        const imageUrl = image.url;
        if (findings.some((candidate) => candidate.imageUrl === imageUrl)) continue;
        findings.push(
          mediaCandidateSchema.parse({
            id: randomUUID(),
            imageUrl,
            originUrl: source.url,
            sourceCandidateId: source.candidateId,
            title: source.title,
            publisher: source.publisher,
            discoveryMethod: image.method,
            discoveredAt: new Date().toISOString(),
            rightsStatus: "pending",
          }),
        );
      }
    } catch {
      // One inaccessible source must not hide candidates from other official sources.
    }
  }
  const packs = await collection();
  const pack = existing ?? newMediaPack(jobId, job.sourceFingerprint);
  if (pack.sourceFingerprint !== job.sourceFingerprint) throw new Error("SOURCE_CHANGED");
  const known = new Set(pack.candidates.map((candidate) => candidate.imageUrl));
  const next = mediaPackSchema.parse({
    ...pack,
    version: pack.version + 1,
    candidates: [
      ...pack.candidates,
      ...findings.filter((candidate) => !known.has(candidate.imageUrl)),
    ],
    updatedAt: new Date().toISOString(),
  });
  const result = existing
    ? await packs.replaceOne({ jobId, version: pack.version }, next)
    : await packs.updateOne(
        { jobId: { $eq: jobId }, version: { $exists: false } },
        { $setOnInsert: next },
        { upsert: true },
      );
  if (!result.acknowledged || (existing && !result.matchedCount))
    throw new Error("VERSION_CONFLICT");
  return (await getMediaPack(jobId))!;
}

export async function reviewMediaCandidate(
  jobId: string,
  actor: StaffActor,
  input: {
    candidateId: string;
    rightsStatus: "approved" | "rejected";
    credit: string;
    permissionBasis: string;
    reviewNote: string;
    select: boolean;
  },
): Promise<MediaPack> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(jobId);
  if (!job || job.stage !== "media_discovery" || job.state !== "queued")
    throw new Error("MEDIA_STAGE_UNAVAILABLE");
  const pack = await getMediaPack(jobId);
  if (!pack || pack.sourceFingerprint !== job.sourceFingerprint)
    throw new Error("MEDIA_PACK_NOT_FOUND");
  if (!pack.candidates.some((candidate) => candidate.id === input.candidateId))
    throw new Error("NOT_FOUND");
  if (
    input.rightsStatus === "approved" &&
    (!input.credit.trim() || input.permissionBasis.trim().length < 10)
  )
    throw new Error("MEDIA_RIGHTS_REQUIRED");
  const now = new Date().toISOString();
  const next = mediaPackSchema.parse({
    ...pack,
    version: pack.version + 1,
    selectedCandidateId:
      input.select && input.rightsStatus === "approved"
        ? input.candidateId
        : pack.selectedCandidateId === input.candidateId
          ? undefined
          : pack.selectedCandidateId,
    decision: input.select && input.rightsStatus === "approved" ? "selected" : pack.decision,
    candidates: pack.candidates.map((candidate) =>
      candidate.id === input.candidateId
        ? {
            ...candidate,
            rightsStatus: input.rightsStatus,
            credit: input.credit.trim() || undefined,
            permissionBasis: input.permissionBasis.trim() || undefined,
            reviewNote: input.reviewNote.trim() || undefined,
            reviewedBy: actor.id,
            reviewedAt: now,
          }
        : candidate,
    ),
    updatedAt: now,
  });
  const result = await (
    await collection()
  ).replaceOne({ jobId, version: pack.version }, next, { ignoreUndefined: true });
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function declineMediaCover(
  jobId: string,
  actor: StaffActor,
  note: string,
): Promise<MediaPack> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(jobId);
  const pack = await getMediaPack(jobId);
  if (!job || !pack || job.stage !== "media_discovery" || job.state !== "queued")
    throw new Error("MEDIA_STAGE_UNAVAILABLE");
  if (pack.candidates.some((candidate) => candidate.rightsStatus !== "rejected"))
    throw new Error("MEDIA_CANDIDATES_UNREVIEWED");
  if (note.trim().length < 10 || note.trim().length > 500)
    throw new Error("MEDIA_DECISION_NOTE_REQUIRED");
  const next = mediaPackSchema.parse({
    ...pack,
    version: pack.version + 1,
    selectedCandidateId: undefined,
    decision: "no_suitable_media",
    decisionNote: note.trim(),
    updatedAt: new Date().toISOString(),
  });
  const result = await (
    await collection()
  ).replaceOne({ jobId, version: pack.version }, next, { ignoreUndefined: true });
  if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
  return next;
}

export async function completeMediaDiscovery(
  jobId: string,
  actor: StaffActor,
  reuse?: { reuseApproved: true },
): Promise<MediaPack> {
  if (!actor.active || !["super_admin", "editor"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const job = await getProductionJob(jobId);
  const pack = await getMediaPack(jobId);
  if (!job || !pack || job.stage !== "media_discovery" || job.state !== "queued")
    throw new Error("MEDIA_STAGE_UNAVAILABLE");
  if (pack.sourceFingerprint !== job.sourceFingerprint || mediaReadiness(pack).length)
    throw new Error("MEDIA_NOT_READY");
  const ready = mediaPackSchema.parse({
    ...pack,
    status: "ready",
    version: pack.version + 1,
    updatedAt: new Date().toISOString(),
  });
  const reviewNote =
    ready.decision === "no_suitable_media"
      ? ready.decisionNote
      : ready.candidates.find((candidate) => candidate.id === ready.selectedCandidateId)
          ?.permissionBasis;
  if (!reviewNote || reviewNote.trim().length < 10) throw new Error("MEDIA_RIGHTS_REQUIRED");
  const output = stageOutputSchema.parse({
    stage: "media_discovery",
    artifactRef: `mediaPack:${ready.id}`,
    inputHash: stageInputHash(job),
    outputHash: mediaPackHash(ready),
    agentVersion: "official-metadata-discovery-v1",
    warnings: [],
    reviewedBy: reuse
      ? ready.candidates.find((candidate) => candidate.id === ready.selectedCandidateId)?.reviewedBy
      : actor.id,
    reviewNote,
    completedAt: new Date().toISOString(),
  });
  const started = await transitionProductionJob({
    id: job.id,
    expectedVersion: job.version,
    command: { type: "start" },
    actor,
  });
  if (started.state !== "running") throw new Error(started.issue?.code ?? "STAGE_NOT_RUNNING");
  await transitionProductionJob(
    {
      id: job.id,
      expectedVersion: started.version,
      command: {
        type: "complete",
        output: { ...output, inputHash: stageInputHash(started) },
      },
      ...(reuse ? { reusedMediaApproval: true } : { actor }),
    },
    {
      onTransition: async ({ session }) => {
        const result = await (
          await collection()
        ).replaceOne({ jobId, version: pack.version }, ready, { session });
        if (!result.matchedCount) throw new Error("VERSION_CONFLICT");
      },
    },
  );
  return ready;
}
