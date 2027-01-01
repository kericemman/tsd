import Link from "next/link";
import Image from "next/image";
import { PasswordInput } from "@/components/password-input";
import { brand } from "@/modules/domain/brand";
import { safePublicReturnTo } from "@/modules/premium/navigation";
import { AuthSubmitButton } from "@/components/auth-submit-button";

export const metadata = { title: "Sign in", robots: { index: false, follow: false } };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; plan?: string; error?: string; sent?: string }>;
}) {
  const params = await searchParams;
  const returnTo = safePublicReturnTo(params.returnTo);
  const oauthReady = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const suffix = new URLSearchParams({
    returnTo,
    ...(params.plan ? { plan: params.plan } : {}),
  }).toString();
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link href="/" className="auth-brand">
          <Image
            src={brand.assets.primary}
            alt={brand.name}
            width={2400}
            height={430}
            unoptimized
          />
        </Link>
        <p className="eyebrow">YOUR TSD ACCOUNT</p>
        <h1>Welcome back.</h1>
        <p>Sign in to manage your reading preferences and membership.</p>
        {params.error && (
          <p className="auth-feedback" role="alert">
            {params.error === "credentials"
              ? "Email or password is incorrect."
              : "We could not complete sign-in. Please try again."}
          </p>
        )}
        {params.sent && (
          <p className="auth-feedback" role="status">
            If the email is registered, a recovery link will arrive shortly.
          </p>
        )}
        <form action="/api/premium/auth/password" method="post" className="auth-form">
          <input type="hidden" name="returnTo" value={returnTo} />
          {params.plan && <input type="hidden" name="plan" value={params.plan} />}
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
          <PasswordInput
            id="password"
            name="password"
            label="Password"
            autoComplete="current-password"
            minLength={1}
          />
          <div className="auth-inline">
            <Link href={`/forgot-password?${suffix}`}>Forgot password?</Link>
            <Link href={`/premium/sign-in?${suffix}`}>Email me a sign-in link</Link>
          </div>
          <AuthSubmitButton pendingLabel="Signing in…">
            Sign in <span aria-hidden="true">→</span>
          </AuthSubmitButton>
        </form>
        {oauthReady && (
          <a className="auth-google" href={`/api/premium/auth/google/start?${suffix}`}>
            Continue with Google
          </a>
        )}
        <p className="auth-switch">
          New to TSD? <Link href={`/register?${suffix}`}>Create an account</Link>
        </p>
        <Link className="auth-back" href="/">
          ← Back to the publication
        </Link>
      </section>
    </main>
  );
}
