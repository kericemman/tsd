import Link from "next/link";
import { EmailPage } from "@/components/email-page";

export const metadata = { title: "You are subscribed", robots: { index: false, follow: false } };

export default function ConfirmedPage() {
  return (
    <EmailPage title="You are subscribed">
      <p>Every email has a link to change what you receive or to unsubscribe.</p>
      <p>
        <Link className="see-all" href="/latest">
          Read the latest stories
        </Link>
      </p>
    </EmailPage>
  );
}
