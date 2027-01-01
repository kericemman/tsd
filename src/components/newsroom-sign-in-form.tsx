"use client";

import { useState } from "react";
import { AuthSubmitButton } from "@/components/auth-submit-button";
import { PasswordInput } from "@/components/password-input";

export function NewsroomSignInForm() {
  const [pending, setPending] = useState(false);

  return (
    <form action="/api/newsroom/session" method="post" onSubmit={() => setPending(true)}>
      <label htmlFor="staff-email">Email address</label>
      <input
        id="staff-email"
        name="email"
        type="email"
        autoComplete="username"
        maxLength={254}
        required
      />
      <PasswordInput
        id="staff-password"
        name="password"
        label="Password"
        autoComplete="current-password"
        minLength={1}
      />
      <AuthSubmitButton pending={pending} pendingLabel="Signing in…">
        Sign in <span aria-hidden="true">→</span>
      </AuthSubmitButton>
    </form>
  );
}
