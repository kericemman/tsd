import { NewsletterSignupForm } from "@/components/newsletter-form";
import { emailReady } from "@/modules/email/provider";

/** The newsletter signup, the same everywhere. Until signup opens it only says it is coming. */
export function EmailSignup({ compact = false }: { compact?: boolean }) {
  const open = process.env.EMAIL_SIGNUP_OPEN === "true";
  return (
    <section
      className={compact ? "signup signup-compact" : "site-shell signup"}
      id="daily-email"
      aria-labelledby="signup-title"
    >
      <div>
        <h2 id="signup-title">Tech news picked for you</h2>
        <p>Choose your topics and places. Free, in simple English.</p>
      </div>
      {open ? (
        <NewsletterSignupForm
          note={
            emailReady()
              ? "We will email you a link to confirm."
              : "Our emails have not started yet. We will send you a link to confirm when they do."
          }
        />
      ) : (
        <p className="signup-soon">Opening soon</p>
      )}
    </section>
  );
}
