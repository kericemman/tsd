import Link from "next/link";
import { PasswordInput } from "@/components/password-input";
import { AuthSubmitButton } from "@/components/auth-submit-button";
export const metadata = { title: "Reset password", robots: { index: false, follow: false } };
export default async function ForgotPassword({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; sent?: string; reset?: string; expired?: string }>;
}) {
  const { token, sent, reset, expired } = await searchParams;
  const validToken = token && /^[A-Za-z0-9_-]{40,100}$/.test(token);
  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">ACCOUNT SECURITY</p>
        <h1>{token ? "Choose a new password." : "Reset your password."}</h1>
        {reset && (
          <p role="status" className="auth-feedback">
            Your password has been updated. You can now sign in.
          </p>
        )}
        {sent && (
          <p role="status" className="auth-feedback">
            If the email is registered for password sign-in, a reset link will arrive shortly.
          </p>
        )}
        {(expired || (token && !validToken)) && (
          <p role="alert" className="auth-feedback">
            This reset link is invalid, expired or already used. Request a fresh link below.
          </p>
        )}
        {!validToken && !reset && (
          <form action="/api/premium/auth/forgot" method="post" className="auth-form">
            <label className="auth-field" htmlFor="email">
              Email address
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </label>
            <AuthSubmitButton pendingLabel="Sending…">Send reset link</AuthSubmitButton>
          </form>
        )}
        {validToken && (
          <form action="/api/premium/auth/reset" method="post" className="auth-form">
            <input type="hidden" name="token" value={token} />
            <PasswordInput
              id="password"
              name="password"
              label="New password"
              autoComplete="new-password"
            />
            <PasswordInput
              id="confirmPassword"
              name="confirmPassword"
              label="Confirm new password"
              autoComplete="new-password"
            />
            <AuthSubmitButton pendingLabel="Updating…">Update password</AuthSubmitButton>
          </form>
        )}
        <Link className="auth-back" href="/sign-in">
          ← Back to sign in
        </Link>
      </section>
    </main>
  );
}
