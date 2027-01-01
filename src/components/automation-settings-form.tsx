"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AutomationSettingsAudit } from "@/modules/automation/settings";
import type { AutomationSettingsRecord } from "@/modules/automation/settings";

const regions = ["Kenya", "East Africa", "Africa", "Global"] as const;
type FormValues = Omit<AutomationSettingsRecord, "id" | "version" | "updatedAt" | "updatedBy">;

function valuesFrom(record: AutomationSettingsRecord): FormValues {
  const {
    id: _id,
    version: _version,
    updatedAt: _updatedAt,
    updatedBy: _updatedBy,
    ...values
  } = record;
  return values;
}

export function AutomationSettingsForm({
  initial,
  changes,
}: {
  initial: AutomationSettingsRecord;
  changes: AutomationSettingsAudit[];
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState<FormValues>(() => valuesFrom(initial));
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const dirty = JSON.stringify(values) !== JSON.stringify(valuesFrom(saved));
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/newsroom/automation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: saved.version, reason, values }),
      });
      const result = (await response.json()) as {
        settings?: AutomationSettingsRecord;
        code?: string;
      };
      if (!response.ok || !result.settings)
        throw new Error(
          result.code === "VERSION_CONFLICT"
            ? "Another administrator changed these settings. Reload to review the latest version."
            : result.code === "INVALID_SETTINGS"
              ? "One or more values are outside the allowed range. Review the fields and try again."
              : "Could not save automation settings. Try again.",
        );
      setSaved(result.settings);
      setValues(valuesFrom(result.settings));
      setReason("");
      setMessage("Settings saved and recorded in the change history.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save automation settings.");
    } finally {
      setPending(false);
    }
  }

  function cancel() {
    setValues(valuesFrom(saved));
    setReason("");
    setMessage("");
  }

  return (
    <div className="automation-layout">
      <form className="automation-form" onSubmit={save}>
        <section className="automation-card">
          <header>
            <div>
              <p className="automation-kicker">Scheduling and delivery</p>
              <h2>Run schedule</h2>
              <p>Runs use Africa/Nairobi time. Stories always require owner review.</p>
            </div>
          </header>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Maximum runs per day</span>
              <input
                type="number"
                min={1}
                max={24}
                value={values.maxRunsPerDay}
                onChange={(event) => set("maxRunsPerDay", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Run every (hours)</span>
              <input
                type="number"
                min={1}
                max={24}
                value={values.scheduleHours}
                onChange={(event) => set("scheduleHours", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Owner delivery</span>
              <select
                value={values.deliveryPreference}
                onChange={(event) =>
                  set("deliveryPreference", event.target.value as FormValues["deliveryPreference"])
                }
              >
                <option value="newsroom">Newsroom review queue</option>
                <option value="newsroom_email">Newsroom + owner email alert</option>
              </select>
              <small>Email alerts require the configured Resend account.</small>
            </label>
          </div>
        </section>
        <section className="automation-card">
          <header>
            <div>
              <p className="automation-kicker">Control plane</p>
              <h2>Automation status</h2>
              <p>Pause and candidate selection are independent of owner approval.</p>
            </div>
            <span
              className={values.globalPaused ? "automation-state is-paused" : "automation-state"}
            >
              {values.globalPaused ? "Paused" : values.automationEnabled ? "Enabled" : "Off"}
            </span>
          </header>
          <div className="automation-toggle-grid">
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.paidAiExecutionEnabled}
                onChange={(event) => set("paidAiExecutionEnabled", event.target.checked)}
              />
              <span>
                <strong>Paid AI execution</strong>
                <small>Allow bounded text requests within the budget below.</small>
              </span>
            </label>
            <label className="automation-toggle">
              <span>
                <strong>AI automation budget (USD cents)</strong>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={values.dailyAiBudgetCents}
                  onChange={(event) => set("dailyAiBudgetCents", Number(event.target.value))}
                />
              </span>
            </label>
            <label className="automation-toggle">
              <span>
                <strong>Budget resets</strong>
                <select
                  value={values.aiBudgetPeriod}
                  onChange={(event) =>
                    set("aiBudgetPeriod", event.target.value as FormValues["aiBudgetPeriod"])
                  }
                >
                  <option value="total">Never: one total amount</option>
                  <option value="daily">Every day at midnight, Nairobi time</option>
                </select>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.globalPaused}
                onChange={(event) => set("globalPaused", event.target.checked)}
              />
              <span>
                <strong>Global pause</strong>
                <small>
                  Stops new handoffs and paid AI requests. Queued research and draft work stays
                  recoverable; generated visuals are marked for retry.
                </small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.automationEnabled}
                onChange={(event) => set("automationEnabled", event.target.checked)}
              />
              <span>
                <strong>Automation available</strong>
                <small>
                  Master switch. Candidate selection remains off until separately enabled.
                </small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.sourceMonitoringEnabled}
                onChange={(event) => set("sourceMonitoringEnabled", event.target.checked)}
              />
              <span>
                <strong>Source monitoring</strong>
                <small>
                  Allows the existing scheduled collector to fetch active approved feeds.
                </small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.automaticCandidateSelectionEnabled}
                onChange={(event) =>
                  set("automaticCandidateSelectionEnabled", event.target.checked)
                }
              />
              <span>
                <strong>Automatic candidate selection</strong>
                <small>Off by default. Does not start research or publish a story.</small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.automaticProductionJobCreationEnabled}
                onChange={(event) =>
                  set("automaticProductionJobCreationEnabled", event.target.checked)
                }
              />
              <span>
                <strong>Create evidence-stage production records</strong>
                <small>
                  When enabled, selected candidates enter a queued evidence workspace only.
                </small>
              </span>
            </label>
          </div>
        </section>

        <section className="automation-card">
          <header>
            <div>
              <p className="automation-kicker">Candidate selection</p>
              <h2>Coverage and eligibility</h2>
              <p>These rules explain why a candidate may or may not be selected.</p>
            </div>
          </header>
          <div className="automation-region-grid">
            <fieldset>
              <legend>Eligible regions</legend>
              {regions.map((region) => (
                <label key={region}>
                  <input
                    type="checkbox"
                    checked={values.eligibleRegions.includes(region)}
                    onChange={(event) =>
                      set(
                        "eligibleRegions",
                        event.target.checked
                          ? [...values.eligibleRegions, region]
                          : values.eligibleRegions.filter((item) => item !== region),
                      )
                    }
                  />
                  {region}
                </label>
              ))}
            </fieldset>
            <label className="automation-field">
              <span>Eligible topics</span>
              <input
                value={values.eligibleTopics.join(", ")}
                onChange={(event) =>
                  set(
                    "eligibleTopics",
                    event.target.value
                      .split(",")
                      .map((topic) => topic.trim())
                      .filter(Boolean),
                  )
                }
                placeholder="Leave blank to allow any source topic"
              />
              <small>Comma separated. Topics match the approved source registry.</small>
            </label>
          </div>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Minimum priority (0–100)</span>
              <input
                type="number"
                min="0"
                max="100"
                value={values.minimumCandidatePriority}
                onChange={(event) => set("minimumCandidatePriority", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Maximum candidate age (hours)</span>
              <input
                type="number"
                min="1"
                max="2160"
                value={values.maximumCandidateAgeHours}
                onChange={(event) => set("maximumCandidateAgeHours", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Minimum source authority</span>
              <select
                value={values.minimumSourceAuthority}
                onChange={(event) =>
                  set(
                    "minimumSourceAuthority",
                    event.target.value as FormValues["minimumSourceAuthority"],
                  )
                }
              >
                <option value="primary">Primary</option>
                <option value="trusted_secondary">Trusted secondary</option>
                <option value="specialist_secondary">Specialist secondary</option>
              </select>
            </label>
            <label className="automation-field">
              <span>Minimum distinct source records</span>
              <input
                type="number"
                min="1"
                max="10"
                value={values.minimumDistinctSources}
                onChange={(event) => set("minimumDistinctSources", Number(event.target.value))}
              />
              <small>Starting-source count only; evidence still needs human review.</small>
            </label>
          </div>
        </section>

        <section className="automation-card">
          <header>
            <div>
              <p className="automation-kicker">Production limits</p>
              <h2>Capacity and review gates</h2>
              <p>Limits apply before creating automatic production records.</p>
            </div>
          </header>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Maximum automatic selections per day</span>
              <input
                type="number"
                min="0"
                max="10"
                value={values.maxAutomaticallySelectedPerDay}
                onChange={(event) =>
                  set("maxAutomaticallySelectedPerDay", Number(event.target.value))
                }
              />
            </label>
            <label className="automation-field">
              <span>Maximum active production jobs</span>
              <input
                type="number"
                min="1"
                max="100"
                value={values.maxActiveProductionJobs}
                onChange={(event) => set("maxActiveProductionJobs", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Maximum concurrent automatic records</span>
              <input
                type="number"
                min="1"
                max="10"
                value={values.maxProductionConcurrency}
                onChange={(event) => set("maxProductionConcurrency", Number(event.target.value))}
              />
              <small>
                Handoffs currently run serially; this is their configured upper ceiling.
              </small>
            </label>
          </div>
          <div className="automation-locked-list">
            <p>
              <strong>Automatic evidence preparation</strong>
              <span>
                Unavailable in Phase 4.1. Editor evidence-stage sign-off remains required.
              </span>
            </p>
            <p>
              <strong>Human review and exception escalation</strong>
              <span>Required for every workflow; these safeguards cannot be disabled.</span>
            </p>
          </div>
        </section>

        <section className="automation-savebar">
          <label className="automation-field">
            <span>Reason for this change</span>
            <input
              required
              minLength={8}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why this configuration is changing"
            />
          </label>
          <div>
            <button
              type="button"
              className="admin-button-secondary"
              disabled={!dirty || pending}
              onClick={cancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-button-primary"
              disabled={!dirty || pending || reason.trim().length < 8}
            >
              {pending ? "Saving…" : "Save controls"}
            </button>
          </div>
          <p className="automation-message" role="status">
            {message}
          </p>
        </section>
      </form>

      <aside className="automation-history">
        <section className="automation-card">
          <p className="automation-kicker">Current version {saved.version}</p>
          <h2>Configuration history</h2>
          <p>Every saved change records the administrator, reason and before/after values.</p>
          {changes.length ? (
            <ol>
              {changes.map((change) => (
                <li key={change.id}>
                  <strong>Version {change.version}</strong>
                  <time dateTime={change.at}>
                    {new Date(change.at).toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })}
                  </time>
                  <span>
                    {change.changedFields
                      .map((field) =>
                        field.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`),
                      )
                      .join(", ")}
                  </span>
                  <small>{change.reason}</small>
                </li>
              ))}
            </ol>
          ) : (
            <p className="automation-no-history">
              No configuration changes have been recorded yet.
            </p>
          )}
        </section>
      </aside>
    </div>
  );
}
