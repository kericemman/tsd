import { EmailPage } from "@/components/email-page";

export const metadata = { title: "Confirm your email", robots: { index: false, follow: false } };

export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <EmailPage title="Confirm your email">
      <p>Press the button to start receiving the free Tech Stories Daily newsletter.</p>
      <form method="post" action="/api/email/confirm" className="email-page-form">
        <input type="hidden" name="token" value={token ?? ""} />
        <button type="submit">Confirm subscription</button>
      </form>
    </EmailPage>
  );
}
