import assert from "node:assert/strict";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { checkStoryQuality } from "../src/modules/newsroom/quality";
import { getNewsroomStory, getStaffByEmail, transitionStory } from "../src/modules/newsroom/store";
import type { EditorialStatus } from "../src/modules/editorial/contracts";

loadEnvConfig(process.cwd());

const storyId = "5c304caf-b76d-4a6c-a38d-fda65341afe7";
const approvedHeadline = "GitHub expands AI secret detection with a new model";
const approvalNote =
  "Emmanuel Kerich approved revision 1 for local publication in the Codex conversation on 2026-10-10. No production deployment was authorized.";

async function main() {
  if (process.env.PUBLICATION_LIVE !== "true") throw new Error("Local publication flag is off");
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin") throw new Error("Active owner missing");
  const actor = { id: owner.id, name: owner.name, role: owner.role, active: owner.active };
  let story = await getNewsroomStory(storyId);
  if (!story) throw new Error("Approved draft missing");
  assert.equal(story.headline, approvedHeadline);
  assert.equal(story.slug, "github-expands-ai-secret-detection-with-new-model");
  if (story.status === "published") {
    process.stdout.write(
      JSON.stringify({ id: story.id, status: story.status, slug: story.slug }) + "\n",
    );
    return;
  }
  assert.equal(story.status, "draft");
  assert.equal(story.revision, 1, "Story changed after owner approval");
  const issues = checkStoryQuality(story).filter((issue) => issue.blocking);
  assert.equal(
    issues.length,
    0,
    `Blocking issues: ${issues.map((issue) => issue.code).join(", ")}`,
  );

  for (const status of [
    "editorial_review",
    "ready_for_review",
    "owner_review",
    "approved",
    "published",
  ] satisfies EditorialStatus[]) {
    story = await transitionStory(story.id, story.revision, status, actor, approvalNote);
  }
  process.stdout.write(
    JSON.stringify(
      { id: story.id, status: story.status, revision: story.revision, slug: story.slug },
      null,
      2,
    ) + "\n",
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `Local publication failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
