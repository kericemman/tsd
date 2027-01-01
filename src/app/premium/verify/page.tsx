export const metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ token?: string; registration?: string }>;
};

export default async function PremiumVerify({ searchParams }: Props) {
  const { token, registration } = await searchParams;
  const activeToken = registration ?? token;
  const validToken = activeToken && /^[A-Za-z0-9_-]{40,100}$/.test(activeToken);

  return (
    <div className="site-shell premium-page">
      <div className="premium-card">
        <p className="eyebrow">Tech Stories Daily Premium</p>
        <h1>{registration ? "Verify your email" : "Confirm sign-in"}</h1>
        <p>
          {registration
            ? "Verify this address to finish creating your TSD account."
            : "Continue to verify this email address and open your account."}
        </p>
        {validToken ? (
          <form action="/api/premium/auth/verify" method="post" className="premium-form">
            <input
              type="hidden"
              name={registration ? "registration" : "token"}
              value={activeToken}
            />
            <button type="submit">
              {registration ? "Verify email and continue" : "Continue securely"}
            </button>
          </form>
        ) : (
          <p className="premium-notice">This link is invalid. Request another sign-in email.</p>
        )}
      </div>
    </div>
  );
}
