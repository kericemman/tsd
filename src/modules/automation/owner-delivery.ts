import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { appUrl } from "@/lib/public-urls";
import { emailProvider } from "@/modules/email/provider";
import { getAutomationSettings } from "./store";

/** Optional owner notification. Story content remains in the protected newsroom. */
export async function notifyOwnerOfReadyStories(): Promise<void> {
  const settings = await getAutomationSettings();
  if (
    settings.globalPaused ||
    !settings.automationEnabled ||
    settings.deliveryPreference !== "newsroom_email"
  )
    return;
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const owner = await db
    .collection<{ id: string; email: string; role: string; active: boolean }>("staffUsers")
    .findOne({ id: settings.updatedBy, role: "super_admin", active: true });
  if (!owner?.email) return;
  const jobs = await db
    .collection<{ id: string; stage: string; state: string; storyBinding?: { revision: number } }>(
      "storyProductionJobs",
    )
    .find({
      stage: "ready_for_owner",
      state: "ready_for_owner",
      updatedAt: { $gte: settings.updatedAt },
    })
    .limit(100)
    .toArray();
  const deliveries = db.collection("automationOwnerNotifications");
  for (const job of jobs) {
    const key = `owner-review-${job.id}-${job.storyBinding?.revision ?? 1}`;
    const claim = await deliveries.updateOne(
      { _id: key as unknown as import("mongodb").ObjectId },
      { $setOnInsert: { status: "sending", at: new Date().toISOString() } },
      { upsert: true },
    );
    if (!claim.upsertedCount) continue;
    try {
      const url = new URL(`/newsroom/production/${job.id}`, appUrl()).toString();
      const result = await emailProvider().send({
        to: owner.email,
        subject: "Tech Stories Daily · Story ready for review",
        html: `<p>A story is ready for your editorial decision.</p><p><a href="${url}">Open secure newsroom review</a></p>`,
        idempotencyKey: key,
      });
      await deliveries.updateOne(
        { _id: key as unknown as import("mongodb").ObjectId },
        { $set: { status: "sent", providerMessageId: result.providerMessageId } },
      );
    } catch {
      // Do not repeat an uncertain send automatically.
      await deliveries.updateOne(
        { _id: key as unknown as import("mongodb").ObjectId },
        { $set: { status: "needs_review" } },
      );
    }
  }
}
