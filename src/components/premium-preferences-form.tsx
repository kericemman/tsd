"use client";

import { useRef, useState } from "react";
import type { PremiumOnboarding } from "@/modules/premium/contracts";

type Profile = PremiumOnboarding & { whatsappPaused?: boolean };
type Props = { profile: Profile | null };

const personas = [
  "student",
  "early_career",
  "developer",
  "freelancer",
  "founder",
  "startup",
  "business_owner",
  "manager",
  "operations_leader",
  "executive",
  "investor",
  "other",
] as const;

const topics = ["AI", "Startups", "Cybersecurity", "Fintech", "Policy", "Digital economy"];
const regions = [
  ["KE", "Kenya"],
  ["EA", "East Africa"],
  ["AF", "Africa"],
  ["GLOBAL", "Global"],
];
const opportunities = ["Funding", "Jobs", "Grants", "Events", "Learning"];
const steps = ["About you", "Your focus", "Delivery"];

export function PremiumPreferencesForm({ profile }: Props) {
  const [step, setStep] = useState(0);
  const [whatsapp, setWhatsapp] = useState(profile?.whatsappConsent ?? false);
  const [primaryPersona, setPrimaryPersona] = useState<string>(profile?.primaryPersona ?? "");
  const [secondaryPersonas, setSecondaryPersonas] = useState(profile?.secondaryPersonas ?? []);
  const panel = useRef<HTMLFieldSetElement>(null);

  function next() {
    const fields = panel.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      "input, select",
    );

    for (const field of fields ?? []) {
      if (!field.reportValidity()) return;
    }

    setStep((current) => Math.min(current + 1, steps.length - 1));
  }

  function changePrimaryPersona(value: string) {
    setPrimaryPersona(value);
    setSecondaryPersonas((current) => current.filter((persona) => persona !== value));
  }

  function toggleSecondaryPersona(persona: (typeof personas)[number], checked: boolean) {
    setSecondaryPersonas((current) =>
      checked ? [...current, persona] : current.filter((item) => item !== persona),
    );
  }

  return (
    <form action="/api/premium/onboarding" method="post" className="premium-form premium-wizard">
      <ol className="premium-progress" aria-label="Setup progress">
        {steps.map((label, index) => (
          <li key={label} aria-current={step === index ? "step" : undefined}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            {label}
          </li>
        ))}
      </ol>

      <fieldset
        ref={step === 0 ? panel : undefined}
        className="premium-wizard-panel"
        hidden={step !== 0}
      >
        <legend>About you</legend>
        <p>Start with your role and country so your brief has the right context.</p>
        <label>
          Your primary role
          <select
            name="primaryPersona"
            value={primaryPersona}
            onChange={(event) => changePrimaryPersona(event.target.value)}
            required
          >
            <option value="" disabled>
              Select your role
            </option>
            {personas.map((persona) => (
              <option key={persona} value={persona}>
                {persona.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <div className="premium-choice-group">
          <strong>Other roles, if relevant (up to three)</strong>
          {personas
            .filter((persona) => persona !== primaryPersona)
            .map((persona) => (
              <label className="premium-check" key={persona}>
                <input
                  type="checkbox"
                  name="secondaryPersonas"
                  value={persona}
                  checked={secondaryPersonas.includes(persona)}
                  disabled={secondaryPersonas.length >= 3 && !secondaryPersonas.includes(persona)}
                  onChange={(event) => toggleSecondaryPersona(persona, event.target.checked)}
                />
                {persona.replaceAll("_", " ")}
              </label>
            ))}
        </div>
        <label>
          Country code
          <input
            name="country"
            maxLength={2}
            defaultValue={profile?.country ?? "KE"}
            required
            aria-describedby="premium-country-help"
          />
        </label>
        <small id="premium-country-help">Use a two-letter code, such as KE for Kenya.</small>
      </fieldset>

      <fieldset
        ref={step === 1 ? panel : undefined}
        className="premium-wizard-panel"
        hidden={step !== 1}
      >
        <legend>Your focus</legend>
        <p>Choose what you want us to watch. You can change these selections later.</p>
        <div className="premium-choice-group">
          <strong>Topics</strong>
          {topics.map((topic) => (
            <label className="premium-check" key={topic}>
              <input
                type="checkbox"
                name="topics"
                value={topic}
                defaultChecked={profile?.topics.includes(topic)}
              />
              {topic}
            </label>
          ))}
        </div>
        <div className="premium-choice-group">
          <strong>Regions</strong>
          {regions.map(([value, label]) => (
            <label className="premium-check" key={value}>
              <input
                type="checkbox"
                name="regions"
                value={value}
                defaultChecked={profile?.regions.includes(value)}
              />
              {label}
            </label>
          ))}
        </div>
        <div className="premium-choice-group">
          <strong>Opportunities</strong>
          {opportunities.map((kind) => (
            <label className="premium-check" key={kind}>
              <input
                type="checkbox"
                name="opportunityTypes"
                value={kind}
                defaultChecked={profile?.opportunityTypes.includes(kind)}
              />
              {kind}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset
        ref={step === 2 ? panel : undefined}
        className="premium-wizard-panel"
        hidden={step !== 2}
      >
        <legend>Delivery</legend>
        <p>Choose a pace. WhatsApp and email permission are independent and optional.</p>
        <label>
          Delivery style
          <select name="deliveryStyle" defaultValue={profile?.deliveryStyle ?? "essential"}>
            <option value="essential">Essential updates</option>
            <option value="daily_brief">Daily brief</option>
            <option value="active">Active updates</option>
            <option value="breaking_only">Breaking only</option>
          </select>
        </label>
        <div className="premium-choice-group">
          <strong>Permissions</strong>
          <label className="premium-check">
            <input
              type="checkbox"
              name="whatsappConsent"
              checked={whatsapp}
              onChange={(event) => setWhatsapp(event.target.checked)}
            />
            Send personalized Premium updates to my WhatsApp.
          </label>
          {whatsapp && (
            <label>
              WhatsApp number
              <input
                name="phoneE164"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                placeholder="+254700000000"
                defaultValue={profile?.phoneE164 ?? ""}
                pattern="\+[1-9][0-9]{7,14}"
                required
              />
              <small>
                Include the country code. Your number must be verified before delivery can begin.
              </small>
            </label>
          )}
          <label className="premium-check">
            <input
              type="checkbox"
              name="emailConsent"
              defaultChecked={profile?.emailConsent ?? false}
            />
            Send me Premium emails.
          </label>
        </div>
      </fieldset>

      <div className="premium-wizard-actions">
        {step > 0 && (
          <button
            className="premium-text-button"
            type="button"
            onClick={() => setStep((current) => current - 1)}
          >
            Back
          </button>
        )}
        {step < steps.length - 1 ? (
          <button type="button" onClick={next}>
            Continue <span aria-hidden="true">→</span>
          </button>
        ) : (
          <button type="submit">Save preferences</button>
        )}
      </div>
    </form>
  );
}
