import { redirect } from "next/navigation";
import { AutomationRunConsole } from "@/components/automation-run-console";
import { AutomationSettingsForm } from "@/components/automation-settings-form";
import { NewsroomActivityChart } from "@/components/newsroom-activity-chart";
import { DeskHeader } from "@/components/newsroom-desk";
import { currentStaff } from "@/modules/newsroom/auth";
import { getAutomationSettings, listAutomationChanges } from "@/modules/automation/store";
import { getAutomationSummary } from "@/modules/automation/handoff";
import { newsroomActivity } from "@/modules/newsroom/dashboard";
import { readConfig } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation", robots: { index: false, follow: false } };

export default async function AutomationPage() {
  const actor = await currentStaff();
  if (!actor?.active) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") redirect("/newsroom");
  const [settings, changes, summary, activity] = await Promise.all([
    getAutomationSettings(),
    listAutomationChanges(),
    getAutomationSummary(),
    newsroomActivity(),
  ]);
  const config = readConfig();
  return (
    <main className="newsroom-shell desk-page">
      <DeskHeader
        title="Automation"
        description="Choose how stories are picked for you, and set limits. Nothing is published without you."
      />
      <AutomationRunConsole initial={settings} />
      <section className="automation-metrics" aria-label="Automation activity today">
        <div>
          <span>Topics checked today</span>
          <strong>{summary.evaluatedToday}</strong>
        </div>
        <div>
          <span>Topics chosen today</span>
          <strong>{summary.selectedToday}</strong>
        </div>
        <div>
          <span>Stories in preparation</span>
          <strong>{summary.activeProductionJobs}</strong>
        </div>
        <div>
          <span>Topics blocked</span>
          <strong>{summary.blockedCandidates}</strong>
        </div>
        <div>
          <span>Failed to start</span>
          <strong>{summary.failedHandoffs}</strong>
        </div>
        <div>
          <span>Can still choose today</span>
          <strong>{summary.dailyRemaining}</strong>
        </div>
      </section>
      <section className="automation-card" aria-labelledby="ai-limits">
        <h2 id="ai-limits">AI limits</h2>
        <dl className="automation-facts">
          <div>
            <dt>OpenAI key</dt>
            <dd>{config.OPENAI_API_KEY ? "Added" : "Missing"}</dd>
          </div>
          <div>
            <dt>Requests per day</dt>
            <dd>{config.AI_DAILY_CALL_LIMIT}</dd>
          </div>
          <div>
            <dt>Budget</dt>
            <dd>
              {settings.paidAiExecutionEnabled
                ? `USD ${(settings.dailyAiBudgetCents / 100).toFixed(2)} ${settings.aiBudgetPeriod === "daily" ? "per day" : "in total"}`
                : config.AI_DAILY_BUDGET_USD_CENTS
                  ? `USD ${(config.AI_DAILY_BUDGET_USD_CENTS / 100).toFixed(2)}`
                  : "Not set, so paid AI is off"}
            </dd>
          </div>
          <div>
            <dt>Set aside per request</dt>
            <dd>
              {settings.paidAiExecutionEnabled
                ? "USD 0.02"
                : `USD ${(config.AI_MAX_REQUEST_COST_USD_CENTS / 100).toFixed(2)}`}
            </dd>
          </div>
        </dl>
      </section>
      <AutomationSettingsForm initial={settings} changes={changes} />
      <NewsroomActivityChart days={activity} />
    </main>
  );
}
