import { Queue, Worker } from "bullmq";
import { loadEnvConfig } from "@next/env";
import { getRedis } from "@/lib/redis";
import { dueSources } from "@/modules/collector/store";
import { fetchSource } from "@/modules/collector/fetch";
import { clusterCandidate, unclusteredCandidates } from "@/modules/collector/clusters";
import { expireOpportunities } from "@/modules/collector/opportunities";
import { embedCandidate } from "@/modules/ai/vectors";
import { expirePremiumPeriods } from "@/modules/premium/store";
import { reconcilePendingPremiumPayments } from "@/modules/premium/reconcile";
import {
  reconcileProductionQueues,
  runProductionResearch,
} from "@/modules/production/research-agent";
import { runVisualGeneration } from "@/modules/production/visual-store";
import { runProductionDraft } from "@/modules/production/draft-agent";
import { reconcileAutomaticDrafts } from "@/modules/production/automatic-draft";
import { getAutomationSettings } from "@/modules/automation/store";
import { evaluateAndHandoffCandidates } from "@/modules/automation/handoff";
import {
  automationWindow,
  claimAutomationWindow,
  releaseAutomationWindow,
} from "@/modules/automation/schedule";
import { runDailyStories } from "@/modules/daily/pipeline";
import { sendDailyEmail } from "@/modules/daily/newsletter";
import { sendWaitingConfirmations } from "@/modules/email/messages";
import { notifyOwnerOfReadyStories } from "@/modules/automation/owner-delivery";

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const redis = getRedis();
  await redis.connect();
  const worker = new Worker("maintenance", async () => ({ ok: true }), { connection: redis });
  const sourceQueue = new Queue("source-fetch", { connection: redis });
  const sourceWorker = new Worker(
    "source-fetch",
    async (job) => {
      if (!(await getAutomationSettings()).sourceMonitoringEnabled)
        return { skipped: "source monitoring is paused" };
      return fetchSource(String(job.data.sourceId));
    },
    { connection: redis, concurrency: 2 },
  );
  const clusterQueue = new Queue("candidate-cluster", { connection: redis });
  const clusterWorker = new Worker(
    "candidate-cluster",
    async (job) => clusterCandidate(String(job.data.candidateId)),
    { connection: redis, concurrency: 1 },
  );
  const embedWorker = new Worker(
    "candidate-embed",
    async (job) => embedCandidate(String(job.data.candidateId), String(job.data.actorId)),
    { connection: redis, concurrency: 1 },
  );
  const researchWorker = new Worker(
    "production-research",
    async (job) =>
      runProductionResearch(
        String(job.data.jobId),
        String(job.data.actorId),
        undefined,
        typeof job.data.recoveryAuthorizationId === "string"
          ? job.data.recoveryAuthorizationId
          : undefined,
      ),
    { connection: redis, concurrency: 1 },
  );
  const visualWorker = new Worker(
    "production-visual",
    async (job) =>
      runVisualGeneration(
        String(job.data.jobId),
        String(job.data.actorId),
        undefined,
        undefined,
        typeof job.data.authorizationId === "string" ? job.data.authorizationId : undefined,
      ),
    { connection: redis, concurrency: 1, lockDuration: 240_000 },
  );
  const draftWorker = new Worker(
    "production-draft",
    async (job) => runProductionDraft(String(job.data.jobId), String(job.data.actorId)),
    { connection: redis, concurrency: 1, lockDuration: 120_000 },
  );
  const candidateHandoffQueue = new Queue("candidate-auto-selection", { connection: redis });
  const candidateHandoffWorker = new Worker(
    "candidate-auto-selection",
    async () => evaluateAndHandoffCandidates(),
    { connection: redis, concurrency: 1 },
  );
  const schedule = async () => {
    try {
      await notifyOwnerOfReadyStories();
    } catch {
      process.stderr.write(
        JSON.stringify({ queue: "owner-notifications", code: "NOTIFICATION_CHECK_FAILED" }) + "\n",
      );
    }
    try {
      await reconcileAutomaticDrafts();
    } catch (error) {
      process.stderr.write(
        JSON.stringify({
          level: "error",
          queue: "automatic-draft",
          message: error instanceof Error ? error.message : "Draft scheduling failed",
        }) + "\n",
      );
    }
    try {
      const result = await reconcileProductionQueues();
      if (result.restored || result.escalated || result.orphaned)
        process.stdout.write(
          JSON.stringify({ level: "info", queue: "production-reconcile", ...result }) + "\n",
        );
    } catch (error) {
      process.stderr.write(
        JSON.stringify({
          level: "error",
          queue: "production-reconcile",
          message: error instanceof Error ? error.message : "Production reconciliation failed",
        }) + "\n",
      );
    }
    try {
      const settings = await getAutomationSettings();
      if (settings.sourceMonitoringEnabled)
        for (const source of await dueSources())
          await sourceQueue.add(
            "fetch-source",
            { sourceId: source.id },
            {
              jobId: `fetch-${source.id}`,
              attempts: 3,
              backoff: { type: "exponential", delay: 60000 },
              removeOnComplete: true,
              removeOnFail: 1000,
            },
          );
      for (const candidate of await unclusteredCandidates())
        await clusterQueue.add(
          "cluster-candidate",
          { candidateId: candidate.id },
          {
            jobId: `cluster-${candidate.id}`,
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: true,
            removeOnFail: 1000,
          },
        );
      if (
        settings.automationEnabled &&
        !settings.globalPaused &&
        settings.automaticCandidateSelectionEnabled &&
        settings.automaticProductionJobCreationEnabled
      ) {
        const window = automationWindow(new Date(), settings.scheduleHours, settings.maxRunsPerDay);
        const key = window.key;
        if (window.slot < settings.maxRunsPerDay && (await claimAutomationWindow(key))) {
          try {
            await candidateHandoffQueue.add(
              "evaluate-candidates",
              { requestedAt: new Date().toISOString() },
              {
                jobId: `automatic-selection-${key}`,
                attempts: 3,
                backoff: { type: "exponential", delay: 30_000 },
                removeOnComplete: true,
                removeOnFail: 1000,
              },
            );
          } catch (error) {
            await releaseAutomationWindow(key);
            throw error;
          }
        }
      }
      await expireOpportunities();
    } catch (error) {
      process.stderr.write(
        JSON.stringify({
          level: "error",
          queue: "source-fetch",
          message: error instanceof Error ? error.message : "Source scheduling failed",
        }) + "\n",
      );
    }
    try {
      await expirePremiumPeriods();
      const result = await reconcilePendingPremiumPayments();
      if (result.checked || result.errors)
        process.stdout.write(
          JSON.stringify({ level: "info", queue: "premium-reconcile", ...result }) + "\n",
        );
    } catch (error) {
      process.stderr.write(
        JSON.stringify({
          level: "error",
          queue: "premium-reconcile",
          message: error instanceof Error ? error.message : "Premium reconciliation failed",
        }) + "\n",
      );
    }
  };
  const timer = setInterval(() => void schedule(), 5 * 60_000);
  void schedule();
  // The daily flow keeps its own state in MongoDB, so the owner's buttons work within seconds.
  const every = (name: string, work: () => Promise<unknown>) => {
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        await work();
      } catch (error) {
        process.stderr.write(
          JSON.stringify({
            level: "error",
            queue: name,
            message: error instanceof Error ? error.message : "Unknown error",
          }) + "\n",
        );
      } finally {
        busy = false;
      }
    };
    void check();
    return setInterval(() => void check(), 20_000);
  };
  const dailyTimers = [
    every("daily-stories", () => runDailyStories()),
    every("daily-email", () => sendDailyEmail()),
    every("email-confirmations", () => sendWaitingConfirmations()),
  ];
  worker.on("failed", (job, error) => {
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "maintenance",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    );
  });
  sourceWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "source-fetch",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  clusterWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "candidate-cluster",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  embedWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "candidate-embed",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  researchWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "production-research",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  visualWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "production-visual",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  draftWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "production-draft",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  candidateHandoffWorker.on("failed", (job, error) =>
    process.stderr.write(
      JSON.stringify({
        level: "error",
        queue: "candidate-auto-selection",
        jobId: job?.id,
        message: error.message,
      }) + "\n",
    ),
  );
  process.stdout.write(
    JSON.stringify({ level: "info", message: "worker started", queue: "maintenance" }) + "\n",
  );
  const shutdown = async () => {
    clearInterval(timer);
    dailyTimers.forEach((item) => clearInterval(item));
    await Promise.all([
      worker.close(),
      sourceWorker.close(),
      clusterWorker.close(),
      embedWorker.close(),
      researchWorker.close(),
      visualWorker.close(),
      draftWorker.close(),
      candidateHandoffWorker.close(),
      sourceQueue.close(),
      clusterQueue.close(),
      candidateHandoffQueue.close(),
    ]);
    await redis.quit();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  process.stderr.write(
    JSON.stringify({
      level: "error",
      message: error instanceof Error ? error.message : "Worker startup failed",
    }) + "\n",
  );
  process.exitCode = 1;
});
