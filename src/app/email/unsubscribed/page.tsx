import { EmailPage } from "@/components/email-page";

export const metadata = { title: "Unsubscribed", robots: { index: false, follow: false } };

export default function UnsubscribedPage() {
  return (
    <EmailPage title="You are unsubscribed">
      <p>We will not send you any more newsletters.</p>
    </EmailPage>
  );
}
