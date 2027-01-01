import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { checkStoryQuality } from "../src/modules/newsroom/quality";
import { createStory, getStaffByEmail } from "../src/modules/newsroom/store";
import type { StoryInput } from "../src/modules/newsroom/story";

loadEnvConfig(process.cwd());

const sourceUrl =
  "https://github.blog/changelog/2026-10-07-purpose-built-model-for-leaked-secret-detection/";
const slug = "github-expands-ai-secret-detection-with-new-model";

const paragraphs = [
  "GitHub says it has moved existing AI-detected Password alerts to a new model designed to identify likely credentials from surrounding code. The change applies to customers who already receive those alerts; GitHub describes it as an automatic upgrade.",
  "The company also outlined two additional uses for the model. AI-based detection in push protection is in private preview, while checks in the Copilot /security-review command are planned for a later private preview. Those checks are separate from the alert upgrade already in place.",
  "Existing AI-detected secret alert scans remain included with GitHub Secret Protection and GitHub Advanced Security at no extra charge, according to GitHub. The optional push protection and security review checks are expected to use AI Credits when their billing begins. GitHub says administrators will need to enable the new checks, subject to their organisation’s policies.",
  "For development teams, the practical distinction is between alerts that GitHub says have already switched models and optional checks that are still in or awaiting preview. GitHub’s notice does not establish a Kenya-specific rollout or impact, and it does not provide independent measurements of the model’s accuracy. Teams considering the optional checks should review eligibility and credit controls before enabling them.",
];

async function main() {
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin") throw new Error("Active owner missing");
  const actor = { id: owner.id, name: owner.name, role: owner.role, active: owner.active };
  const sourceId = randomUUID();
  const input: StoryInput = {
    slug,
    headline: "GitHub expands AI secret detection with a new model",
    standfirst:
      "Existing AI-detected Password alerts have switched models, while optional push protection and Copilot security checks follow separate preview and billing paths.",
    type: "product_update",
    category: "cybersecurity",
    authorName: "Tech Stories Daily Team",
    riskLevel: "standard",
    document: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: paragraphs[0] }] },
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "What changes now" }],
        },
        ...paragraphs.slice(1).map((text) => ({
          type: "paragraph" as const,
          content: [{ type: "text" as const, text }],
        })),
      ],
    },
    sources: [
      {
        id: sourceId,
        publisher: "GitHub Changelog",
        title: "Purpose-built model for leaked secret detection",
        url: sourceUrl,
        authority: "primary",
        accessState: "accessible",
        retrievedAt: new Date().toISOString(),
      },
    ],
    citations: [0, 2, 3, 4].map((blockIndex) => ({ blockIndex, sourceId })),
    claims: [
      {
        id: randomUUID(),
        text: "GitHub says customers with AI-detected Password alerts were automatically upgraded to its new model.",
        status: "verified",
        important: true,
        sourceIds: [sourceId],
        evidence: [{ sourceId, relation: "supports", note: "Model availability, first bullet" }],
      },
      {
        id: randomUUID(),
        text: "GitHub says AI-detected alerts remain included with GHSP and GHAS, while optional new checks will consume AI Credits.",
        status: "verified",
        important: true,
        sourceIds: [sourceId],
        evidence: [{ sourceId, relation: "supports", note: "Billing notice and availability" }],
      },
    ],
  };
  const story = await createStory(input, actor);
  const issues = checkStoryQuality(story).filter((issue) => issue.blocking);
  if (issues.length)
    throw new Error(`Draft quality issues: ${issues.map((i) => i.code).join(", ")}`);
  process.stdout.write(
    JSON.stringify({ id: story.id, slug, status: story.status, issues }, null, 2) + "\n",
  );
  await mongoose.disconnect();
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Draft preparation failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
