import Link from "next/link";
import { EmailPage } from "@/components/email-page";
import { NewsletterPreferencesForm } from "@/components/newsletter-form";
import type { EmailPreferences } from "@/modules/email/preferences";
import { subscriberForPreferences, unsubscribeToken } from "@/modules/email/store";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Change what you receive",
  robots: { index: false, follow: false },
};

/** What someone who subscribed before choices existed receives. */
const everything: EmailPreferences = {
  topics: ["all"],
  regions: ["kenya", "east-africa", "africa", "global"],
  delivery: ["daily", "opportunities"],
};

export default async function PreferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  // The address is not shown, because emails get forwarded.
  const subscriber =
    typeof token === "string" ? await subscriberForPreferences(token).catch(() => null) : null;
  if (!subscriber || !token)
    return (
      <EmailPage title="This link does not work">
        <p>Use the link in your newest email from us, or sign up again.</p>
        <p>
          <Link className="see-all" href="/#daily-email">
            Sign up
          </Link>
        </p>
      </EmailPage>
    );
  return (
    <EmailPage title="Change what you receive">
      {subscriber.requestedPreferences && (
        <p>These are the choices you just sent us. Save them to use them.</p>
      )}
      <NewsletterPreferencesForm
        token={token}
        current={subscriber.requestedPreferences ?? subscriber.preferences ?? everything}
      />
      <p>
        <Link
          href={`/email/unsubscribe?token=${encodeURIComponent(unsubscribeToken(subscriber.id))}`}
        >
          Unsubscribe from everything
        </Link>
      </p>
    </EmailPage>
  );
}
