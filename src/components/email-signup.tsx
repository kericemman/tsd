import { emailReady } from "@/modules/email/provider";

/** The daily email form. Until signup opens it only says that the email is coming. */
export function EmailSignup({ compact = false }: { compact?: boolean }) {
  const open = process.env.EMAIL_SIGNUP_OPEN === "true";
  return (
    <section
      className={compact ? "email-signup email-signup-compact" : "site-shell email-signup"}
      id="daily-email"
      aria-labelledby="email-signup-title"
    >
      <div>
        <h2 id="email-signup-title">The day’s tech news in one email</h2>
        <p>Simple English, every day. Free.</p>
      </div>
      {open ? (
        <form method="post" action="/api/email/signup">
          <label htmlFor="email-signup">Email address</label>
          <div>
            <input id="email-signup" name="email" type="email" required autoComplete="email" />
            <button type="submit">Sign up</button>
          </div>
          <label>
            <input name="consent" type="checkbox" value="yes" required />
            <span>
              Save my address and send me the free Tech Stories Daily email each day. Every email
              has an unsubscribe link.
            </span>
          </label>
          <input
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{ position: "absolute", left: "-9999px" }}
          />
          <p>
            {emailReady()
              ? "We will email you a link to confirm."
              : "The daily email has not started yet. We will send you a link to confirm when it does."}
          </p>
        </form>
      ) : (
        <p className="email-signup-soon">Opening soon</p>
      )}
    </section>
  );
}
