"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  allTopics,
  deliveryChoices,
  regionChoices,
  topicChoices,
  type EmailPreferences,
} from "@/modules/email/preferences";

type Group = "topics" | "regions" | "delivery";
type Choices = Record<Group, string[]>;
type Problem = { field?: string; message: string };

const groups: Record<
  Group,
  { question: string; empty: string; choices: readonly { value: string; label: string }[] }
> = {
  topics: {
    question: "What would you like to stay informed about?",
    empty: "Choose at least one topic.",
    choices: [...topicChoices, { value: allTopics, label: "All technology updates" }],
  },
  regions: {
    question: "Which places do you want news about?",
    empty: "Choose at least one region.",
    choices: regionChoices,
  },
  delivery: {
    question: "What should we send you?",
    empty: "Choose at least one newsletter.",
    choices: deliveryChoices,
  },
};

function toggled(group: Group, current: string[], value: string): string[] {
  if (current.includes(value)) return current.filter((item) => item !== value);
  if (group !== "topics") return [...current, value];
  return value === allTopics
    ? [allTopics]
    : [...current.filter((item) => item !== allTopics), value];
}

function ChoiceGroup({
  group,
  selected,
  onToggle,
  problem,
  children,
}: {
  group: Group;
  selected: string[];
  onToggle: (value: string) => void;
  problem?: string;
  children?: ReactNode;
}) {
  const errorId = useId();
  const { question, choices } = groups[group];
  return (
    <fieldset className="signup-group" aria-describedby={problem ? errorId : undefined}>
      <legend tabIndex={-1}>{question}</legend>
      <div className="signup-choices">
        {choices.map(({ value, label }) => (
          <label key={value} className="signup-choice">
            <input
              type="checkbox"
              name={group}
              value={value}
              checked={selected.includes(value)}
              onChange={() => onToggle(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {problem && (
        <p className="signup-error" id={errorId} role="alert">
          {problem}
        </p>
      )}
      {children}
    </fieldset>
  );
}

/** Posts the form and returns what went wrong, or the page to open next. */
async function submitForm(form: HTMLFormElement): Promise<{ next?: string; problem?: Problem }> {
  try {
    const response = await fetch(form.action, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams(new FormData(form) as unknown as Record<string, string>),
    });
    const result = (await response.json()) as { next?: string; error?: string; field?: string };
    if (response.ok && result.next) return { next: result.next };
    return { problem: { field: result.field, message: result.error ?? "Please try again." } };
  } catch {
    return {
      problem: { message: "We could not reach the site. Check your connection and retry." },
    };
  }
}

const steps: { fields: string[] }[] = [
  { fields: ["name", "email"] },
  { fields: ["topics"] },
  { fields: ["regions"] },
  { fields: ["delivery", "consent"] },
];

/** Signup in four short steps. One form holds them all, so nothing is lost when going back. */
export function NewsletterSignupForm({ note }: { note: string }) {
  const router = useRouter();
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const moved = useRef(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [choices, setChoices] = useState<Choices>({
    topics: [],
    regions: [],
    delivery: ["daily"],
  });
  const last = steps.length - 1;

  useEffect(() => setReady(true), []);
  // Moves keyboard and screen reader users to the start of the new step.
  useEffect(() => {
    if (!moved.current) return;
    form.current?.querySelector<HTMLElement>(".signup-step:not([hidden]) legend")?.focus();
  }, [step]);

  const go = (to: number) => {
    moved.current = true;
    setProblem(undefined);
    setStep(to);
  };
  const toggle = (group: Group) => (value: string) => {
    setProblem(undefined);
    setChoices((current) => ({ ...current, [group]: toggled(group, current[group], value) }));
  };
  const field = (name: string) => form.current!.elements.namedItem(name) as HTMLInputElement;
  const check = (): Problem | undefined => {
    if (step === 0) {
      if (field("name").value.trim().length < 2)
        return { field: "name", message: "Enter your full name." };
      if (!field("email").value.trim() || !field("email").validity.valid)
        return { field: "email", message: "Enter a valid email address." };
    }
    for (const name of steps[step].fields)
      if (name in groups && !choices[name as Group].length)
        return { field: name, message: groups[name as Group].empty };
    if (step === last && !field("consent").checked)
      return { field: "consent", message: "Tick the box to agree to receive our emails." };
  };
  const show = (found: Problem) => {
    setProblem(found);
    if (found.field && !(found.field in groups)) field(found.field)?.focus();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const found = check();
    if (found) return show(found);
    if (step < last) return go(step + 1);
    setBusy(true);
    setProblem(undefined);
    const result = await submitForm(event.currentTarget);
    if (result.next) return router.push(result.next);
    setBusy(false);
    const back = steps.findIndex(({ fields }) => fields.includes(result.problem?.field ?? ""));
    if (back >= 0) setStep(back);
    setProblem(result.problem);
  };
  const error = (name: string) => (problem?.field === name ? problem.message : undefined);
  const describe = (name: string) => ({
    "aria-invalid": error(name) ? true : undefined,
    "aria-describedby": error(name) ? `${id}-${name}-error` : undefined,
  });
  const message = (name: string) =>
    error(name) && (
      <p className="signup-error" id={`${id}-${name}-error`} role="alert">
        {error(name)}
      </p>
    );

  return (
    <form
      ref={form}
      className="signup-form"
      method="post"
      action="/api/email/signup"
      noValidate={ready}
      onSubmit={submit}
    >
      <div className="signup-progress">
        <p>
          Step {step + 1} of {steps.length}
        </p>
        <span aria-hidden="true">
          {steps.map((_, index) => (
            <i key={index} className={index <= step ? "is-done" : undefined} />
          ))}
        </span>
      </div>

      <div className="signup-step" hidden={step !== 0}>
        <fieldset className="signup-group">
          <legend tabIndex={-1}>Your details</legend>
          <div className="signup-details">
            <div>
              <label htmlFor={`${id}-name`}>Full name</label>
              <input
                id={`${id}-name`}
                name="name"
                type="text"
                autoComplete="name"
                maxLength={100}
                required
                {...describe("name")}
              />
              {message("name")}
            </div>
            <div>
              <label htmlFor={`${id}-email`}>Email address</label>
              <input
                id={`${id}-email`}
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                {...describe("email")}
              />
              {message("email")}
            </div>
          </div>
        </fieldset>
        <input
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="signup-trap"
        />
      </div>
      <div className="signup-step" hidden={step !== 1}>
        <ChoiceGroup
          group="topics"
          selected={choices.topics}
          onToggle={toggle("topics")}
          problem={error("topics")}
        />
      </div>
      <div className="signup-step" hidden={step !== 2}>
        <ChoiceGroup
          group="regions"
          selected={choices.regions}
          onToggle={toggle("regions")}
          problem={error("regions")}
        />
      </div>
      <div className="signup-step" hidden={step !== 3}>
        <ChoiceGroup
          group="delivery"
          selected={choices.delivery}
          onToggle={toggle("delivery")}
          problem={error("delivery")}
        />
        <label className="signup-consent">
          <input name="consent" type="checkbox" value="yes" required {...describe("consent")} />
          <span>
            I agree to receive these free emails from Tech Stories Daily. I can unsubscribe at any
            time.
          </span>
        </label>
        {message("consent")}
        <p className="signup-note">{note}</p>
      </div>

      {problem && !problem.field && (
        <p className="signup-error" role="alert">
          {problem.message}
        </p>
      )}
      <div className="signup-actions">
        {step > 0 && (
          <button type="button" className="signup-back" onClick={() => go(step - 1)}>
            Back
          </button>
        )}
        {step < last && (
          <button type="submit" className="signup-next">
            Continue
          </button>
        )}
        <button type="submit" className="signup-submit" hidden={step !== last} disabled={busy}>
          {busy ? "Subscribing" : "Subscribe"}
        </button>
      </div>
    </form>
  );
}

/** For a subscriber who opened the private link in their own email. */
export function NewsletterPreferencesForm({
  token,
  current,
}: {
  token: string;
  current: EmailPreferences;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [choices, setChoices] = useState<Choices>(current);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const empty = (Object.keys(groups) as Group[]).find((group) => !choices[group].length);
    if (empty) return setProblem({ field: empty, message: groups[empty].empty });
    setBusy(true);
    const result = await submitForm(event.currentTarget);
    if (result.next) return router.push(result.next);
    setBusy(false);
    setProblem(result.problem);
  };
  return (
    <form
      className="signup-form signup-form-light"
      method="post"
      action="/api/email/preferences"
      onSubmit={submit}
    >
      <input type="hidden" name="token" value={token} />
      {(Object.keys(groups) as Group[]).map((group) => (
        <ChoiceGroup
          key={group}
          group={group}
          selected={choices[group]}
          onToggle={(value) => {
            setProblem(undefined);
            setChoices((now) => ({ ...now, [group]: toggled(group, now[group], value) }));
          }}
          problem={problem?.field === group ? problem.message : undefined}
        />
      ))}
      {problem && !problem.field && (
        <p className="signup-error" role="alert">
          {problem.message}
        </p>
      )}
      <div className="signup-actions">
        <button type="submit" disabled={busy}>
          {busy ? "Saving" : "Save my choices"}
        </button>
      </div>
    </form>
  );
}
