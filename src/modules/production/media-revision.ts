import mongoose from "mongoose";
import { getNewsroomStory, getStaffById, writeProductionRevision } from "@/modules/newsroom/store";
import { getMediaPack } from "./media-store";
import { getProductionJob, transitionProductionJob } from "./store";

export async function finishRevisionMedia(jobId: string) {
  const job = await getProductionJob(jobId);
  const request = job?.revisionRequests?.at(-1);
  if (
    !job?.storyBinding ||
    job.stage !== "draft" ||
    job.state !== "queued" ||
    !request ||
    !request.categories.every((category) => ["cover", "inline_media", "video"].includes(category))
  )
    return;
  const actor = await getStaffById(request.actorId);
  const story = await getNewsroomStory(job.storyBinding.storyId);
  if (
    !actor ||
    actor.role !== "super_admin" ||
    !story ||
    story.revision !== job.storyBinding.revision
  )
    return;
  if (
    request.categories.length === 1 &&
    request.categories[0] === "video" &&
    /\b(remove|delete|omit)\b/i.test(request.note)
  ) {
    const content = story.document.content.filter((block) => block.type !== "youtube");
    if (content.length === story.document.content.length) return;
    const citations = story.citations.map((citation) => ({
      ...citation,
      blockIndex:
        citation.blockIndex -
        story.document.content
          .slice(0, citation.blockIndex)
          .filter((block) => block.type === "youtube").length,
    }));
    await transitionProductionJob(
      {
        id: jobId,
        expectedVersion: job.version,
        actor,
        command: {
          type: "finish_media_revision",
          storyBinding: { storyId: story.id, revision: story.revision + 1 },
          note: "Remove the requested video.",
        },
      },
      {
        onTransition: async ({ session }) => {
          await writeProductionRevision(
            story.id,
            story.revision,
            { ...story, document: { type: "doc", content }, citations },
            session,
          );
        },
      },
    );
    return;
  }
  const media = await getMediaPack(jobId);
  const selected = media?.candidates.find(
    (candidate) => candidate.id === media.selectedCandidateId,
  );
  if (
    !actor ||
    actor.role !== "super_admin" ||
    !story ||
    story.revision !== job.storyBinding.revision ||
    !selected ||
    selected.rightsStatus !== "approved" ||
    !selected.credit ||
    !selected.permissionBasis
  )
    return;
  // External metadata does not establish image dimensions or a managed asset.
  // Only reuse a previously approved managed asset with complete provenance.
  const db = mongoose.connection.db!;
  const asset = await db.collection("mediaAssets").findOne({
    sourceUrl: selected.imageUrl,
    approvalStatus: "approved",
    uploadStatus: "uploaded",
    processingStatus: "ready",
    archivedAt: { $exists: false },
  });
  if (!asset || !asset.width || !asset.height || !asset.creator || !asset.licence) return;
  if (request.categories.some((category) => category === "video")) return;
  const hero = {
    src: "/api/media/" + asset.id,
    mediaAssetId: String(asset.id),
    alt: String(asset.alt || selected.title),
    width: Number(asset.width),
    height: Number(asset.height),
    caption: String(asset.caption || selected.title),
    credit: selected.credit,
    rightsStatus: "approved" as const,
    originUrl: selected.originUrl,
    creator: String(asset.creator),
    licence: String(asset.licence),
    verificationNote: selected.permissionBasis,
    generated: Boolean(asset.aiGenerated),
  };
  const inline = request.categories.includes("inline_media");
  const cover = request.categories.includes("cover");
  // An inline position must be explicit. Never guess which image to replace.
  const position = /\b(?:block|position)\s+(\d+)\b/i.exec(request.note);
  const index = position ? Number(position[1]) - 1 : -1;
  if ((!cover && !inline) || (inline && story.document.content[index]?.type !== "image")) return;
  if (cover && inline) return;
  const document = inline
    ? {
        type: "doc" as const,
        content: story.document.content.map((block, i) =>
          i === index
            ? {
                type: "image" as const,
                attrs: {
                  mediaAssetId: hero.mediaAssetId,
                  src: hero.src,
                  alt: hero.alt,
                  width: hero.width,
                  height: hero.height,
                  caption: hero.caption,
                  credit: hero.credit,
                },
              }
            : block,
        ),
      }
    : story.document;
  await transitionProductionJob(
    {
      id: jobId,
      expectedVersion: job.version,
      actor,
      command: {
        type: "finish_media_revision",
        storyBinding: { storyId: story.id, revision: story.revision + 1 },
        note: inline
          ? "Replace the specified inline image with approved media."
          : "Reuse approved managed cover for requested revision.",
      },
    },
    {
      onTransition: async ({ session }) => {
        await writeProductionRevision(
          story.id,
          story.revision,
          { ...story, document, ...(cover ? { hero } : {}) },
          session,
        );
      },
    },
  );
}
