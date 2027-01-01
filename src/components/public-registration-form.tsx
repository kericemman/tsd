"use client";

import { useState } from "react";
import Link from "next/link";
import { PasswordInput } from "@/components/password-input";

export function PublicRegistrationForm({ returnTo, plan }: { returnTo: string; plan?: string }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const matches = confirmation.length === 0 || password === confirmation;
  return (
    <form
      action="/api/premium/auth/register"
      method="post"
      className="auth-form"
      onSubmit={(event) => {
        if (password.length < 12 || password !== confirmation) {
          event.preventDefault();
          return;
        }
        setSubmitting(true);
      }}
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      {plan && <input type="hidden" name="plan" value={plan} />}
      <label className="auth-field" htmlFor="fullName">
        Full name
        <input id="fullName" name="fullName" autoComplete="name" maxLength={100} required />
      </label>
      <label className="auth-field" htmlFor="email">
        Email address
        <input id="email" name="email" type="email" autoComplete="email" maxLength={254} required />
      </label>
      <PasswordInput
        id="password"
        name="password"
        label="Password"
        autoComplete="new-password"
        value={password}
        onValueChange={setPassword}
      />
      <PasswordInput
        id="confirmPassword"
        name="confirmPassword"
        label="Confirm password"
        autoComplete="new-password"
        value={confirmation}
        onValueChange={setConfirmation}
      />
      <p className="auth-hint" aria-live="polite">
        {!matches
          ? "Passwords do not match."
          : password.length > 0 && password.length < 12
            ? "Add " + (12 - password.length) + " more characters to meet the minimum."
            : "Use at least 12 characters. A longer passphrase is easier to remember."}
      </p>
      <label className="auth-check">
        <input type="checkbox" name="terms" value="yes" required /> I agree to the{" "}
        <Link href="/terms">Terms</Link> and acknowledge the{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </label>
      <button
        className="auth-submit"
        type="submit"
        disabled={submitting || !matches || password.length < 12}
      >
        {submitting ? (
          "Creating account…"
        ) : (
          <>
            Create account <span aria-hidden="true">→</span>
          </>
        )}
      </button>
    </form>
  );
}
