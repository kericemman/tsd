import Link from "next/link";

export const metadata = {
  title: "Premium sign-in",
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ sent?: string; error?: string }>;
};

export default async function PremiumSignIn({ searchParams }: Props) {
  const params = await searchParams;

  return (
    <div className="site-shell premium-page">
      <div className="premium-card">
        <p className="eyebrow">Tech Stories Daily Premium</p>
        <h1>Your account, one secure link away.</h1>
        <p>
          Enter your email address. We’ll send a one-time link to access your preferences and
          membership.
        </p>
        <p className="premium-notice">
          This email-link option is for existing accounts. New accounts use the registration page
          and must verify their email.
        </p>
        {params.sent && (
          <p role="status" className="premium-notice">
            If this address has an account or registration is open, a sign-in link is on its way. It
            expires in 15 minutes.
          </p>
        )}
        {params.error && (
          <p role="alert" className="premium-notice">
            That link has expired or already been used. Request a new one.
          </p>
        )}
        <form action="/api/premium/auth/request" method="post" className="premium-form">
          <label>
            Email address
            <input name="email" type="email" autoComplete="email" maxLength={254} required />
          </label>
          <input
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            className="premium-honeypot"
            aria-hidden="true"
          />
          <button type="submit">Email me a sign-in link</button>
        </form>
        <p>
          <Link href="/sign-in">Use password sign-in</Link>
          {process.env.PUBLIC_ACCOUNTS_OPEN === "true" && (
            <>
              {" "}
              · <Link href="/register">Create account</Link>
            </>
          )}
        </p>
        <Link href="/premium">← About Premium</Link>
      </div>
    </div>
  );
}
