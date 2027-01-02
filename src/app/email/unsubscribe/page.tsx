import { EmailPage } from "@/components/email-page";

export const metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <EmailPage title="Unsubscribe">
      <p>You will stop receiving all Tech Stories Daily newsletters.</p>
      <form method="post" action="/api/email/unsubscribe" className="email-page-form">
        <input type="hidden" name="token" value={token ?? ""} />
        <button type="submit">Unsubscribe</button>
      </form>
    </EmailPage>
  );
}
