import Link from "next/link";
import Image from "next/image";
import { PublicRegistrationForm } from "@/components/public-registration-form";
import { AuthSubmitButton } from "@/components/auth-submit-button";
import { brand } from "@/modules/domain/brand";
import { safePublicReturnTo } from "@/modules/premium/navigation";

export const metadata = { title: "Create an account", robots: { index: false, follow: false } };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; plan?: string; sent?: string; error?: string }>;
}) {
  const params = await searchParams;
  const returnTo = safePublicReturnTo(params.returnTo);
  const oauthReady = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const suffix = new URLSearchParams({
    returnTo,
    ...(params.plan ? { plan: params.plan } : {}),
  }).toString();
  const open = process.env.PUBLIC_ACCOUNTS_OPEN === "true";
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
        <p className="eyebrow">A MORE PERSONAL BRIEF</p>
        <h1>Create your account.</h1>
        <p>Save your interests and manage your TSD membership in one place.</p>
        {!open && (
          <p className="auth-feedback" role="status">
            New account registration is not open yet. You can still sign in to an existing account.
          </p>
        )}
        {params.sent && (
          <p className="auth-feedback" role="status">
            Check your email for a verification link. It expires in 30 minutes.
          </p>
        )}
        {params.error && (
          <p className="auth-feedback" role="alert">
            {params.error === "terms"
              ? "Please accept the Terms and Privacy Policy to continue with Google."
              : params.error === "google"
                ? "Google sign-in could not be completed. You can try again or use email registration."
                : params.error === "closed"
                  ? "New account registration is currently closed."
                  : "We could not start registration. Check your details and try again."}
          </p>
        )}
        {open && <PublicRegistrationForm returnTo={returnTo} plan={params.plan} />}
        {oauthReady && open && (
          <form action="/api/premium/auth/google/start" method="post" className="auth-form">
            <input type="hidden" name="returnTo" value={returnTo} />
            {params.plan && <input type="hidden" name="plan" value={params.plan} />}
            <label className="auth-check">
              <input type="checkbox" name="terms" value="yes" required />I agree to the{" "}
              <Link href="/terms">Terms</Link> and acknowledge the{" "}
              <Link href="/privacy">Privacy Policy</Link>.
            </label>
            <AuthSubmitButton pendingLabel="Connecting…">Continue with Google</AuthSubmitButton>
          </form>
        )}
        <p className="auth-switch">
          Already have an account? <Link href={`/sign-in?${suffix}`}>Sign in</Link>
        </p>
        <Link className="auth-back" href="/">
          ← Back to the publication
        </Link>
      </section>
    </main>
  );
}
