import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import type { CandidateRecord } from "@/modules/collector/store";
import type { ProductionJob } from "@/modules/production/workflow";
import type { StoryRecord } from "./story";

export type ActivityDay = { date: string; leads: number; published: number };

function nairobiDate(value: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

export async function newsroomDashboardData(): Promise<{
  activity: ActivityDay[];
  production: ProductionJob[];
  productionCount: number;
  attention: ProductionJob[];
  attentionCount: number;
}> {
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = new Date();
    day.setUTCHours(12, 0, 0, 0);
    day.setUTCDate(day.getUTCDate() - (13 - index));
    return { date: nairobiDate(day), leads: 0, published: 0 };
  });
  const first = `${days[0].date}T00:00:00.000+03:00`;
  const [leads, published, production, productionCount, attention, attentionCount] =
    await Promise.all([
      db
        .collection<CandidateRecord>("storyCandidates")
        .aggregate<{ _id: string; count: number }>([
          { $match: { detectedAt: { $gte: new Date(first).toISOString() } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  date: { $toDate: "$detectedAt" },
                  format: "%Y-%m-%d",
                  timezone: "Africa/Nairobi",
                },
              },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      db
        .collection<StoryRecord>("articles")
        .aggregate<{ _id: string; count: number }>([
          { $match: { publishedAt: { $gte: new Date(first).toISOString() } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  date: { $toDate: "$publishedAt" },
                  format: "%Y-%m-%d",
                  timezone: "Africa/Nairobi",
                },
              },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      db
        .collection<ProductionJob>("storyProductionJobs")
        .find({ state: { $in: ["queued", "running"] } })
        .sort({ updatedAt: -1 })
        .limit(4)
        .toArray(),
      db.collection<ProductionJob>("storyProductionJobs").countDocuments({
        state: { $in: ["queued", "running"] },
      }),
      db
        .collection<ProductionJob>("storyProductionJobs")
        .find({ state: { $in: ["needs_attention", "failed"] } })
        .sort({ updatedAt: -1 })
        .limit(4)
        .toArray(),
      db.collection<ProductionJob>("storyProductionJobs").countDocuments({
        state: { $in: ["needs_attention", "failed"] },
      }),
    ]);
  const byDate = new Map(days.map((day) => [day.date, day]));
  for (const row of leads) {
    const day = byDate.get(row._id);
    if (day) day.leads = row.count;
  }
  for (const row of published) {
    const day = byDate.get(row._id);
    if (day) day.published = row.count;
  }
  return { activity: days, production, productionCount, attention, attentionCount };
}
