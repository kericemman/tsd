"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AutomationSettingsRecord } from "@/modules/automation/settings";

type LiveJob = {
  id: string;
  title: string;
  stage: string;
  state: string;
  stages: { stage: string; complete: boolean; current: boolean; execution: string | null }[];
};
type LiveStatus = { nextAt: string; windowClaimed: boolean; jobs: LiveJob[] };
const stageLabels: Record<string, string> = {
  evidence: "Evidence",
  research: "Research",
  media_discovery: "Source media",
  visual_creation: "Visuals",
  draft: "Writing",
  citation: "Citations",
  editorial_review: "Editorial review",
  ready_for_owner: "Owner review",
};

const runProblems: Record<string, string> = {
  AUTOMATION_NOT_READY:
    "Story selection is switched off. Turn it on in Automation controls, then try again.",
  DAILY_RUN_LIMIT: "Today's run limit is used up. Selection resumes tomorrow.",
  WINDOW_ALREADY_RUN:
    "This time window has already run. Stories are checked again at the next one.",
  QUEUE_UNAVAILABLE:
    "The job queue is not responding. Check that Redis and the worker are running.",
};

async function runProblem(response: Response): Promise<string> {
  const code = await response
    .json()
    .then((body: { code?: string }) => body.code ?? "")
    .catch(() => "");
  return runProblems[code] ?? "Stories could not be checked just now. Try again shortly.";
}

export function AutomationRunConsole({ initial }: { initial: AutomationSettingsRecord }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [connected, setConnected] = useState(true);
  const [live, setLive] = useState<LiveStatus | null>(null);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch("/api/newsroom/automation/live", { cache: "no-store" });
        if (!response.ok) throw new Error("Unavailable");
        const data = await response.json();
        if (active) {
          setSettings(data.settings);
          setLive(data);
          setConnected(true);
          router.refresh();
        }
      } catch {
        if (active) setConnected(false);
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [router]);

  const running = settings.automationEnabled && !settings.globalPaused;
  async function runNow() {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/newsroom/automation/run", { method: "POST" });
      if (!response.ok) throw new Error(await runProblem(response));
      setMessage("Checking topics now. Follow it in Stories in preparation.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start the check.");
    } finally {
      setPending(false);
    }
  }
  async function toggle() {
    setPending(true);
    setMessage("");
    try {
      const { id: _id, version, updatedAt: _at, updatedBy: _by, ...values } = settings;
      const response = await fetch("/api/newsroom/automation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedVersion: version,
          reason: running
            ? "Owner paused automation from dashboard."
            : "Owner started automation from dashboard.",
          values: {
            ...values,
            automationEnabled: true,
            globalPaused: running,
            // Starting means choosing stories too; neither switch runs AI or publishes.
            ...(running
              ? {}
              : {
                  automaticCandidateSelectionEnabled: true,
                  automaticProductionJobCreationEnabled: true,
                }),
          },
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.settings)
        throw new Error(
          data.code === "VERSION_CONFLICT"
            ? "Settings changed elsewhere. Refresh and try again."
            : "Could not update automation. Check the automation settings.",
        );
      setSettings(data.settings);
      if (running) {
        setMessage("Automation paused.");
      } else {
        const run = await fetch("/api/newsroom/automation/run", { method: "POST" });
        setMessage(
          run.ok
            ? "Automation is on and checking topics now."
            : `Automation is on. ${await runProblem(run)}`,
        );
      }
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update automation.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="automation-live" aria-label="Live automation monitor">
      <div className="automation-live-head">
        <div>
          <h2>
            <span className={running && connected ? "live-dot" : "live-dot off"} /> Automation is{" "}
            {running ? "on" : "paused"}
          </h2>
          <p>It chooses topics and prepares stories. You still approve each one.</p>
        </div>
        <button
          type="button"
          className="nr-button nr-button-primary"
          disabled={pending || !connected}
          onClick={() => void toggle()}
        >
          {pending ? "Updating…" : running ? "Pause automation" : "Start automation"}
        </button>
      </div>
      <div className="automation-live-metrics">
        <div>
          <small>Runs</small>
          <strong>Every {settings.scheduleHours} hours</strong>
        </div>
        <div>
          <small>Most runs per day</small>
          <strong>{settings.maxRunsPerDay}</strong>
        </div>
        <div>
          <small>Next run (Nairobi time)</small>
          <strong>
            {running && live
              ? new Intl.DateTimeFormat("en-KE", {
                  timeZone: "Africa/Nairobi",
                  hour: "numeric",
                  minute: "2-digit",
                }).format(new Date(live.nextAt))
              : "Not planned"}
          </strong>
        </div>
      </div>
      <p className="automation-live-caption">
        {settings.paidAiExecutionEnabled
          ? `Paid AI is on: USD ${(settings.dailyAiBudgetCents / 100).toFixed(2)} ${settings.aiBudgetPeriod === "daily" ? "per day" : "in total"}.`
          : "Paid AI is off."}
      </p>
      {running && (
        <button
          type="button"
          className="nr-button nr-button-primary"
          disabled={pending || !connected}
          onClick={() => void runNow()}
        >
          Check topics now
        </button>
      )}
      <div className="automation-live-feed">
        <div className="automation-live-feed-head">
          <strong>Latest stories in preparation</strong>
          <Link href="/newsroom/production">See all</Link>
        </div>
        {live?.jobs.length ? (
          live.jobs.map((job) => (
            <article className="automation-live-job" key={job.id}>
              <div className="automation-live-job-head">
                <Link href={`/newsroom/production/${job.id}`}>{job.title}</Link>
                <span>{job.state.replaceAll("_", " ")}</span>
              </div>
              <ol className="automation-stage-track">
                {job.stages.map((stage) => (
                  <li
                    key={stage.stage}
                    className={stage.current ? "current" : stage.complete ? "complete" : ""}
                  >
                    <span aria-hidden="true">
                      {stage.complete ? "✓" : stage.current ? "●" : "○"}
                    </span>
                    {stageLabels[stage.stage] ?? stage.stage}
                  </li>
                ))}
              </ol>
            </article>
          ))
        ) : (
          <p>{connected ? "Nothing in preparation yet." : "Cannot load this right now."}</p>
        )}
      </div>
      <p role="status" aria-live="polite" className="automation-live-caption">
        {message ||
          (!connected
            ? "Connection lost. Refresh to reconnect."
            : "This page updates by itself. The background worker must be running.")}
      </p>
    </section>
  );
}
