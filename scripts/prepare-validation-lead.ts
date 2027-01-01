import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import type { CandidateRecord } from "../src/modules/collector/store";
import { beginEvidencePack, updateEvidencePack } from "../src/modules/production/evidence-store";
import { evidenceReadiness } from "../src/modules/production/evidence";
import { getStaffByEmail } from "../src/modules/newsroom/store";
import { selectProductionJob } from "../src/modules/production/store";

loadEnvConfig(process.cwd());

const announcementUrl =
  "https://github.blog/changelog/2026-10-07-purpose-built-model-for-leaked-secret-detection";
const exactExtract =
  "Customers with AI-detected Password alerts have automatically been upgraded to the new model.";
const claimText =
  "GitHub says existing customers with AI-detected Password alerts were automatically upgraded to its new model.";
const locator = "Model availability, first bullet (agent-prepared; verify against the page)";

async function main() {
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin")
    throw new Error("Active owner account not found");
  const actor = { id: owner.id, name: owner.name, role: owner.role, active: owner.active };
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const candidate = await db
    .collection<CandidateRecord>("storyCandidates")
    .findOne({ canonicalUrl: announcementUrl });
  if (!candidate) throw new Error("Validation lead was not collected");
  const job = await selectProductionJob({ candidateId: candidate.id }, actor);
  let pack = await beginEvidencePack(job.id, actor);
  if (pack.status !== "collecting") throw new Error("Evidence pack already completed");
  let document = pack.documents.find(
    (item) => item.kind === "document_extract" && item.url === announcementUrl,
  );
  if (!document) {
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor,
      action: {
        type: "add_document",
        url: announcementUrl,
        title: candidate.title,
        publisher: "GitHub Changelog",
        authority: "primary",
        excerpt: exactExtract,
        locator,
      },
    });
    document = pack.documents.find(
      (item) => item.kind === "document_extract" && item.url === announcementUrl,
    );
  }
  if (!document) throw new Error("Document extract not saved");
  for (const feed of pack.documents.filter((item) => item.kind === "feed_excerpt")) {
    if (pack.claims.some((claim) => claim.evidence.some((link) => link.documentId === feed.id)))
      continue;
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor,
      action: { type: "remove_document", documentId: feed.id },
    });
  }
  let claim = pack.claims.find((item) => item.text === claimText);
  if (!claim) {
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor,
      action: { type: "add_claim", text: claimText, important: true },
    });
    claim = pack.claims.find((item) => item.text === claimText);
  }
  if (!claim) throw new Error("Claim not saved");
  if (
    !claim.evidence.some((link) => link.documentId === document.id && link.relation === "supports")
  )
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor,
      action: {
        type: "link_claim",
        claimId: claim.id,
        documentId: document.id,
        relation: "supports",
        passage: exactExtract,
        locator,
      },
    });
  if (
    !pack.timeline.some(
      (item) => item.description === "GitHub published the secret detection release notice.",
    )
  )
    pack = await updateEvidencePack({
      jobId: job.id,
      expectedVersion: pack.version,
      actor,
      action: {
        type: "add_timeline",
        at: candidate.publishedAt ?? candidate.detectedAt,
        precision: "day",
        description: "GitHub published the secret detection release notice.",
        documentIds: [document.id],
      },
    });
  process.stdout.write(
    JSON.stringify(
      {
        jobId: job.id,
        url: `/newsroom/production/${job.id}`,
        status: pack.status,
        readinessItems: evidenceReadiness(pack),
        note: "Agent-prepared evidence awaits human source verification and evidence-stage sign-off. No article or research run was created.",
      },
      null,
      2,
    ) + "\n",
  );
  await mongoose.disconnect();
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Validation lead preparation failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
