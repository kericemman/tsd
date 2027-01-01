import { Queue } from "bullmq";
import { getRedis } from "@/lib/redis";
import { staffMutation } from "@/modules/newsroom/http";
import { getAutomationSettings } from "@/modules/automation/store";
import {
  automationWindow,
  claimAutomationWindow,
  releaseAutomationWindow,
} from "@/modules/automation/schedule";

export async function POST(request: Request) {
  const auth = await staffMutation(request);
  if (auth.error) return auth.error;
  if (auth.actor.role !== "super_admin")
    return Response.json({ code: "FORBIDDEN" }, { status: 403 });
  const settings = await getAutomationSettings();
  if (
    !settings.automationEnabled ||
    settings.globalPaused ||
    !settings.automaticCandidateSelectionEnabled ||
    !settings.automaticProductionJobCreationEnabled
  )
    return Response.json({ code: "AUTOMATION_NOT_READY" }, { status: 409 });
  const redis = getRedis();
  const queue = new Queue("candidate-auto-selection", { connection: redis });
  const window = automationWindow(new Date(), settings.scheduleHours, settings.maxRunsPerDay);
  if (window.slot >= settings.maxRunsPerDay)
    return Response.json({ code: "DAILY_RUN_LIMIT" }, { status: 409 });
  const key = window.key;
  try {
    if (!(await claimAutomationWindow(key)))
      return Response.json({ code: "WINDOW_ALREADY_RUN" }, { status: 409 });
    const job = await queue.add(
      "evaluate-candidates",
      { requestedAt: new Date().toISOString() },
      {
        jobId: `automatic-selection-${key}`,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: 1000,
      },
    );
    return Response.json({ queued: true, jobId: job.id });
  } catch {
    await releaseAutomationWindow(key);
    return Response.json({ code: "QUEUE_UNAVAILABLE" }, { status: 503 });
  } finally {
    await queue.close();
  }
}
