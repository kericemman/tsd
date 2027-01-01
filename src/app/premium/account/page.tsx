import { redirect } from "next/navigation";
import { PremiumPreferencesForm } from "@/components/premium-preferences-form";
import { currentPremiumUser } from "@/modules/premium/auth";
import { configuredPremiumPlans } from "@/modules/premium/contracts";
import { premiumAccountSnapshot } from "@/modules/premium/store";
import { PasswordSettingsForm } from "@/components/password-settings-form";

export const metadata = {
  title: "Premium account",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ saved?: string; error?: string; password?: string }> };

export default async function PremiumAccount({ searchParams }: Props) {
  const user = await currentPremiumUser();
  if (!user) redirect("/sign-in?returnTo=%2Fpremium%2Faccount");

  const [{ profile, subscription }, params] = await Promise.all([
    premiumAccountSnapshot(user.id),
    searchParams,
  ]);
  const plans =
    process.env.PREMIUM_CHECKOUT_OPEN === "true"
      ? configuredPremiumPlans().filter((plan) => plan.active)
      : [];
  const preferences = profile
    ? {
        userId: profile.userId,
        email: profile.email,
        phoneE164: profile.phoneE164,
        country: profile.country,
        primaryPersona: profile.primaryPersona,
        secondaryPersonas: profile.secondaryPersonas,
        topics: profile.topics,
        regions: profile.regions,
        opportunityTypes: profile.opportunityTypes,
        deliveryStyle: profile.deliveryStyle,
        whatsappConsent: profile.whatsappConsent,
        emailConsent: profile.emailConsent,
        whatsappPaused: profile.whatsappPaused,
      }
    : null;

  const active =
    subscription?.status === "active" || subscription?.status === "cancel_at_period_end";
  const phoneVerified = Boolean(
    profile?.phoneVerifiedAt && profile.verifiedPhoneE164 === profile.phoneE164,
  );

  const membershipTitle = active
    ? "Your membership is active."
    : profile
      ? "Your profile is ready."
      : "Start with your priorities.";
  const membershipDescription =
    active && subscription
      ? `Your current paid period ends ${new Date(subscription.currentPeriodEnd).toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "long" })}.`
      : profile
        ? "Your preferences are saved. Plans will appear here after payment testing is complete."
        : "Set up your focus and delivery choices in three short steps.";

  let whatsappStatus = "Off";
  let deliveryMessage = "Permission is off.";
  if (profile?.whatsappConsent) {
    whatsappStatus = profile.whatsappPaused
      ? "Paused"
      : phoneVerified
        ? "Ready when paid"
        : "Number unverified";
    deliveryMessage = profile.whatsappPaused
      ? "Paused until you resume."
      : phoneVerified
        ? "Your number is verified. Delivery also requires an active plan."
        : "Your number has not been verified. WhatsApp delivery is disabled until verification is available and complete.";
  }

  return (
    <div className="site-shell premium-account">
      <header className="premium-account-head">
        <div>
          <p className="eyebrow">Tech Stories Daily / Your account</p>
          <h1>Your intelligence desk.</h1>
          <p>One place for your focus, delivery choices and membership.</p>
        </div>
        <form action="/api/premium/auth/sign-out" method="post">
          <button className="premium-text-button">Sign out</button>
        </form>
      </header>

      {params.saved && (
        <p role="status" className="premium-notice">
          Your changes have been saved.
        </p>
      )}
      {params.error && (
        <p role="alert" className="premium-notice premium-error">
          We could not save that change. Check your details and try again.
        </p>
      )}
      {params.password && (
        <p role={params.password === "saved" ? "status" : "alert"} className="premium-notice">
          {params.password === "saved"
            ? "Your password was saved."
            : params.password === "incorrect"
              ? "The current password was incorrect."
              : "Use matching passwords with at least 12 characters."}
        </p>
      )}

      <div className="premium-account-grid">
        <div className="premium-account-main">
          <section className="premium-panel premium-membership" id="membership">
            <div className="premium-panel-head">
              <span>Membership</span>
              <h2>{membershipTitle}</h2>
              <p>{membershipDescription}</p>
            </div>
            <div className="premium-membership-meta">
              <span>
                <strong>Account email</strong>
                {user.email}
              </span>
              <span>
                <strong>WhatsApp</strong>
                {whatsappStatus}
              </span>
              <span>
                <strong>Plan status</strong>
                {subscription?.status?.replaceAll("_", " ") ?? "Not started"}
              </span>
            </div>
          </section>

          <section className="premium-panel">
            <div className="premium-panel-head">
              <span>Account security</span>
              <h2>{user.passwordHash ? "Change your password." : "Add a password."}</h2>
              <p>
                {user.passwordHash
                  ? "Enter your current password before setting a new one."
                  : "You can keep using email links or add a password for sign-in."}
              </p>
            </div>
            <PasswordSettingsForm hasPassword={Boolean(user.passwordHash)} />
          </section>

          <section className="premium-panel premium-preferences" id="preferences">
            <div className="premium-panel-head">
              <span>01 / Personalization</span>
              <h2>Make this yours.</h2>
              <p>Choose what matters to you. You can review and change it whenever you like.</p>
            </div>
            {profile ? (
              <details className="premium-edit-details">
                <summary>
                  Edit preferences <span aria-hidden="true">⌄</span>
                </summary>
                <PremiumPreferencesForm profile={preferences} />
              </details>
            ) : (
              <PremiumPreferencesForm profile={null} />
            )}
          </section>
        </div>

        <aside className="premium-account-side">
          <section className="premium-panel premium-status">
            <div className="premium-panel-head">
              <span>02 / Delivery</span>
              <h2>Stay in control.</h2>
              <p>WhatsApp updates require your permission and can be changed at any time.</p>
            </div>
            {profile ? (
              <>
                <div className="premium-controls">
                  <h3>WhatsApp updates</h3>
                  <p>{deliveryMessage}</p>
                  <div className="premium-control-actions">
                    <form action="/api/premium/delivery" method="post">
                      <input
                        type="hidden"
                        name="action"
                        value={profile.whatsappPaused ? "resume" : "pause"}
                      />
                      <button
                        type="submit"
                        className="premium-text-button"
                        disabled={!profile.whatsappConsent}
                      >
                        {profile.whatsappPaused ? "Resume" : "Pause"}
                      </button>
                    </form>
                    {profile.whatsappConsent && (
                      <form action="/api/premium/delivery" method="post">
                        <input type="hidden" name="action" value="stop" />
                        <button type="submit" className="premium-text-button">
                          Stop WhatsApp
                        </button>
                      </form>
                    )}
                  </div>
                </div>
                {subscription?.status === "active" && (
                  <div className="premium-controls">
                    <h3>Paid access</h3>
                    <p>End Premium when this paid period finishes. This does not issue a refund.</p>
                    <form action="/api/premium/cancel" method="post">
                      <button type="submit" className="premium-text-button">
                        End at period end
                      </button>
                    </form>
                  </div>
                )}
                {subscription?.status === "cancel_at_period_end" && (
                  <p className="premium-notice">
                    Your membership will end when the current paid period finishes.
                  </p>
                )}
              </>
            ) : (
              <p className="premium-notice">Save your preferences to see delivery controls.</p>
            )}
          </section>

          <section className="premium-panel premium-plan-panel">
            <div className="premium-panel-head">
              <span>03 / Plans</span>
              <h2>Choose when ready.</h2>
              <p>
                {plans.length
                  ? "Available plans are shown below."
                  : "Pricing stays hidden until the payment journey is tested."}
              </p>
            </div>
            {plans.length > 0 && profile ? (
              <div className="premium-plans">
                {plans.map((plan) => (
                  <form action="/api/premium/checkout" method="post" key={plan.id}>
                    <input type="hidden" name="planId" value={plan.id} />
                    <strong>{plan.title}</strong>
                    <p>
                      KES {(plan.amountMinor / 100).toLocaleString("en-KE")} / {plan.billingPeriod}
                    </p>
                    <button type="submit">Continue to payment</button>
                  </form>
                ))}
              </div>
            ) : (
              <p className="premium-notice">
                {plans.length
                  ? "Finish your preferences before choosing a plan."
                  : "Plans are not available yet."}
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
