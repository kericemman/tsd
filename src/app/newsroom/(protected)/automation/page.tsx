import { redirect } from "next/navigation";
import { AutomationSettingsForm } from "@/components/automation-settings-form";
import { DeskHeader } from "@/components/newsroom-desk";
import { currentStaff } from "@/modules/newsroom/auth";
import { getAutomationSettings, listAutomationChanges } from "@/modules/automation/store";
import { getAutomationSummary } from "@/modules/automation/handoff";
import { readConfig } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation controls", robots: { index: false, follow: false } };

export default async function AutomationPage() {
  const actor = await currentStaff();
  if (!actor?.active) redirect("/newsroom/sign-in");
  if (actor.role !== "super_admin") redirect("/newsroom");
  const [settings, changes, summary] = await Promise.all([
    getAutomationSettings(),
    listAutomationChanges(),
    getAutomationSummary(),
  ]);
  const config = readConfig();
  return (
    <main className="newsroom-shell desk-page automation-page">
      <DeskHeader
        label="WORKFLOW GOVERNANCE"
        title="Automation controls"
        description="Set safe operating limits for candidate selection. Human evidence review and owner publication authority stay in place."
      />
      <section className="automation-metrics" aria-label="Automation activity today">
        <div>
          <span>Evaluated today</span>
          <strong>{summary.evaluatedToday}</strong>
        </div>
        <div>
          <span>Selected today</span>
          <strong>{summary.selectedToday}</strong>
        </div>
        <div>
          <span>Active production</span>
          <strong>{summary.activeProductionJobs}</strong>
        </div>
        <div>
          <span>Blocked candidates</span>
          <strong>{summary.blockedCandidates}</strong>
        </div>
        <div>
          <span>Failed handoffs</span>
          <strong>{summary.failedHandoffs}</strong>
        </div>
        <div>
          <span>Daily capacity remaining</span>
          <strong>{summary.dailyRemaining}</strong>
        </div>
      </section>
      <section className="desk-item" aria-label="AI safeguards">
        <h2>AI safeguards</h2>
        <p>Provider access and spending limits are configured on the server.</p>
        <dl className="desk-meta">
          <div>
            <dt>OpenAI key</dt>
            <dd>{config.OPENAI_API_KEY ? "Configured" : "Missing"}</dd>
          </div>
          <div>
            <dt>Daily request limit</dt>
            <dd>{config.AI_DAILY_CALL_LIMIT}</dd>
          </div>
          <div>
            <dt>Daily budget</dt>
            <dd>
              {settings.paidAiExecutionEnabled
                ? `USD ${(settings.dailyAiBudgetCents / 100).toFixed(2)} ${settings.aiBudgetPeriod === "daily" ? "per day" : "in total, no reset"}`
                : config.AI_DAILY_BUDGET_USD_CENTS
                  ? `USD ${(config.AI_DAILY_BUDGET_USD_CENTS / 100).toFixed(2)}`
                  : "Unset · paid requests blocked"}
            </dd>
          </div>
          <div>
            <dt>Reserved per request</dt>
            <dd>
              {settings.paidAiExecutionEnabled
                ? "USD 0.02 · bounded GPT-6 Luna text"
                : `USD ${(config.AI_MAX_REQUEST_COST_USD_CENTS / 100).toFixed(2)}`}
            </dd>
          </div>
        </dl>
        <p>
          Budget reservations use the configured request ceiling. Scoped authorizations can permit
          individual requests during a global pause.
        </p>
      </section>
      <AutomationSettingsForm initial={settings} changes={changes} />
    </main>
  );
}
