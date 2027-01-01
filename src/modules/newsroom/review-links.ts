import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { StaffActor } from "./policy";
import { getNewsroomStory } from "./store";
import { issueReviewToken, verifyReviewToken } from "./review-link-token";
import { appUrl } from "@/lib/public-urls";

type StoredLink = {
  nonce: string;
  storyId: string;
  revision: number;
  expiresAt: Date;
  createdBy: string;
  consumedAt?: Date;
  consumedBy?: string;
};

async function collection() {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const links = db.collection<StoredLink>("ownerReviewLinks");
  await links.createIndex({ nonce: 1 }, { unique: true });
  await links.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  return links;
}

export async function createOwnerReviewLink(storyId: string, actor: StaffActor): Promise<string> {
  if (!actor.active || !["editor", "super_admin"].includes(actor.role))
    throw new Error("FORBIDDEN");
  const story = await getNewsroomStory(storyId);
  if (!story) throw new Error("NOT_FOUND");
  if (story.status !== "ready_for_review") throw new Error("STATUS_LOCKED");
  const { token, payload } = issueReviewToken(story.id, story.revision);
  await (
    await collection()
  ).insertOne({
    nonce: payload.nonce,
    storyId: story.id,
    revision: story.revision,
    expiresAt: new Date(payload.expiresAt),
    createdBy: actor.id,
  });
  return new URL(`/newsroom/review-link?token=${encodeURIComponent(token)}`, appUrl()).toString();
}

export async function consumeOwnerReviewLink(
  token: string,
  actor: StaffActor,
): Promise<string | null> {
  if (!actor.active || actor.role !== "super_admin") return null;
  const payload = verifyReviewToken(token);
  if (!payload) return null;
  const links = await collection();
  const used = await links.findOneAndUpdate(
    {
      nonce: payload.nonce,
      storyId: payload.storyId,
      revision: payload.revision,
      consumedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    },
    { $set: { consumedAt: new Date(), consumedBy: actor.id } },
    { returnDocument: "after" },
  );
  if (!used) return null;
  const story = await getNewsroomStory(payload.storyId);
  return story?.revision === payload.revision && story.status === "ready_for_review"
    ? story.id
    : null;
}
