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
              <h2>When it runs</h2>
              <p>Nairobi time.</p>
            </div>
          </header>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Most runs per day</span>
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
              <span>Tell me about new stories</span>
              <select
                value={values.deliveryPreference}
                onChange={(event) =>
                  set("deliveryPreference", event.target.value as FormValues["deliveryPreference"])
                }
              >
                <option value="newsroom">In the newsroom</option>
                <option value="newsroom_email">In the newsroom and by email</option>
              </select>
              <small>Email needs the Resend account to be set up.</small>
            </label>
          </div>
        </section>
        <section className="automation-card">
          <header>
            <div>
              <h2>What it may do</h2>
              <p>It can never publish. Only you can.</p>
            </div>
            <span
              className={values.globalPaused ? "automation-state is-paused" : "automation-state"}
            >
              {values.globalPaused ? "Paused" : values.automationEnabled ? "On" : "Off"}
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
                <strong>Use paid AI</strong>
                <small>Write text with AI, within the budget.</small>
              </span>
            </label>
            <label className="automation-toggle">
              <span>
                <strong>AI budget (US cents)</strong>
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
                <strong>Budget starts again</strong>
                <select
                  value={values.aiBudgetPeriod}
                  onChange={(event) =>
                    set("aiBudgetPeriod", event.target.value as FormValues["aiBudgetPeriod"])
                  }
                >
                  <option value="total">Never, it is one total</option>
                  <option value="daily">Every day at midnight</option>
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
                <strong>Pause everything</strong>
                <small>Stops new stories and paid AI. Work already started is kept.</small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.automationEnabled}
                onChange={(event) => set("automationEnabled", event.target.checked)}
              />
              <span>
                <strong>Automation on</strong>
                <small>The main switch. The steps below have their own switches.</small>
              </span>
            </label>
            <label className="automation-toggle">
              <input
                type="checkbox"
                checked={values.sourceMonitoringEnabled}
                onChange={(event) => set("sourceMonitoringEnabled", event.target.checked)}
              />
              <span>
                <strong>Check news sources</strong>
                <small>Collect new topics from your approved sources.</small>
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
                <strong>Choose topics for me</strong>
                <small>Only chooses. It does not write or publish.</small>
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
                <strong>Start a story from chosen topics</strong>
                <small>Opens the story at its first step, collecting sources.</small>
              </span>
            </label>
          </div>
        </section>

        <section className="automation-card">
          <header>
            <div>
              <h2>Which topics it may choose</h2>
            </div>
          </header>
          <div className="automation-region-grid">
            <fieldset>
              <legend>Places</legend>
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
              <span>Subjects</span>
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
                placeholder="Leave empty for all subjects"
              />
              <small>Put a comma between subjects.</small>
            </label>
          </div>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Lowest priority (0 to 100)</span>
              <input
                type="number"
                min="0"
                max="100"
                value={values.minimumCandidatePriority}
                onChange={(event) => set("minimumCandidatePriority", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Oldest topic (hours)</span>
              <input
                type="number"
                min="1"
                max="2160"
                value={values.maximumCandidateAgeHours}
                onChange={(event) => set("maximumCandidateAgeHours", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Weakest source allowed</span>
              <select
                value={values.minimumSourceAuthority}
                onChange={(event) =>
                  set(
                    "minimumSourceAuthority",
                    event.target.value as FormValues["minimumSourceAuthority"],
                  )
                }
              >
                <option value="primary">Official source</option>
                <option value="trusted_secondary">Trusted news site</option>
                <option value="specialist_secondary">Specialist site</option>
              </select>
            </label>
            <label className="automation-field">
              <span>Fewest sources</span>
              <input
                type="number"
                min="1"
                max="10"
                value={values.minimumDistinctSources}
                onChange={(event) => set("minimumDistinctSources", Number(event.target.value))}
              />
              <small>To start with. Facts are still checked later.</small>
            </label>
          </div>
        </section>

        <section className="automation-card">
          <header>
            <div>
              <h2>Limits</h2>
            </div>
          </header>
          <div className="automation-number-grid">
            <label className="automation-field">
              <span>Most topics chosen per day</span>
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
              <span>Most stories in preparation</span>
              <input
                type="number"
                min="1"
                max="100"
                value={values.maxActiveProductionJobs}
                onChange={(event) => set("maxActiveProductionJobs", Number(event.target.value))}
              />
            </label>
            <label className="automation-field">
              <span>Most automatic stories at once</span>
              <input
                type="number"
                min="1"
                max="10"
                value={values.maxProductionConcurrency}
                onChange={(event) => set("maxProductionConcurrency", Number(event.target.value))}
              />
            </label>
          </div>
        </section>

        <section className="automation-savebar">
          <label className="automation-field">
            <span>Why are you changing this?</span>
            <input
              required
              minLength={8}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="At least 8 letters"
            />
          </label>
          <div>
            <button
              type="button"
              className="nr-button"
              disabled={!dirty || pending}
              onClick={cancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="nr-button nr-button-primary"
              disabled={!dirty || pending || reason.trim().length < 8}
            >
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="automation-message" role="status">
            {message}
          </p>
        </section>
      </form>

      <aside className="automation-history">
        <section className="automation-card">
          <h2>Changes</h2>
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
            <p className="automation-no-history">No changes yet.</p>
          )}
        </section>
      </aside>
    </div>
  );
}
