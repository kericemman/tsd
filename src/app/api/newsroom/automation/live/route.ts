import mongoose from "mongoose";
import { connectMongoDB } from "@/lib/mongodb";
import { currentStaff } from "@/modules/newsroom/auth";
import { getAutomationSettings } from "@/modules/automation/store";
import { automationWindow } from "@/modules/automation/schedule";
import type { ProductionJob } from "@/modules/production/workflow";
import type { ProductionStageExecution } from "@/modules/production/execution";

export const dynamic = "force-dynamic";
export async function GET() {
  const actor = await currentStaff();
  if (!actor?.active || actor.role !== "super_admin")
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  try {
    const settings = await getAutomationSettings();
    await connectMongoDB();
    const db = mongoose.connection.db;
    if (!db) throw new Error("Unavailable");
    const jobs = await db
      .collection<ProductionJob>("storyProductionJobs")
      .find({})
      .sort({ updatedAt: -1 })
      .limit(8)
      .toArray();
    const executions = await db
      .collection<ProductionStageExecution>("storyProductionExecutions")
      .find({ productionId: { $in: jobs.map((j) => j.id) } })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray();
    const now = new Date();
    const window = automationWindow(now, settings.scheduleHours, settings.maxRunsPerDay);
    const claim = await db
      .collection("automationScheduleClaims")
      .findOne({ _id: window.key as unknown as import("mongodb").ObjectId });
    return Response.json(
      {
        settings,
        now: now.toISOString(),
        nextAt: window.nextAt,
        windowClaimed: !!claim,
        jobs: jobs.map((j) => ({
          id: j.id,
          title: j.sourceSnapshots[0]?.title ?? "Story",
          stage: j.stage,
          state: j.state,
          updatedAt: j.updatedAt,
          stages: [
            "evidence",
            "research",
            "media_discovery",
            "visual_creation",
            "draft",
            "citation",
            "editorial_review",
            "ready_for_owner",
          ].map((stage) => ({
            stage,
            complete: j.outputs.some((o) => o.stage === stage),
            current: j.stage === stage,
            execution:
              executions.find((e) => e.productionId === j.id && e.stage === stage)?.status ?? null,
          })),
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ code: "LIVE_STATUS_UNAVAILABLE" }, { status: 503 });
  }
}
