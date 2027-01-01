"use client";

import { useState } from "react";
import { PasswordInput } from "@/components/password-input";
import { AuthSubmitButton } from "@/components/auth-submit-button";

export function PasswordSettingsForm({ hasPassword }: { hasPassword: boolean }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const matches = confirmation.length === 0 || password === confirmation;
  return (
    <form
      action="/api/premium/auth/password/set"
      method="post"
      className="auth-form"
      onSubmit={(event) => {
        if (password.length < 12 || password !== confirmation) event.preventDefault();
      }}
    >
      {hasPassword && (
        <PasswordInput
          id="currentPassword"
          name="currentPassword"
          label="Current password"
          autoComplete="current-password"
          minLength={1}
        />
      )}
      <PasswordInput
        id="newPassword"
        name="password"
        label="New password"
        autoComplete="new-password"
        value={password}
        onValueChange={setPassword}
      />
      <PasswordInput
        id="confirmPassword"
        name="confirmPassword"
        label="Confirm new password"
        autoComplete="new-password"
        value={confirmation}
        onValueChange={setConfirmation}
      />
      <p className="auth-hint" aria-live="polite">
        {!matches
          ? "Passwords do not match."
          : password.length > 0 && password.length < 12
            ? "Add " + (12 - password.length) + " more characters."
            : "Use at least 12 characters."}
      </p>
      <AuthSubmitButton pendingLabel="Saving…">Save password</AuthSubmitButton>
    </form>
  );
}
