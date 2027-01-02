import Link from "next/link";
import { EmailPage } from "@/components/email-page";
import { emailReady } from "@/modules/email/provider";

export const dynamic = "force-dynamic";
export const metadata = { title: "Thank you", robots: { index: false, follow: false } };

/** The same page for every address, so it never tells who is already subscribed. */
export default function EmailRequestedPage() {
  return (
    <EmailPage title="Thank you for signing up">
      <p>
        {emailReady()
          ? "We are sending you an email. Open the link in it to finish."
          : "We have saved your choices. Our emails have not started yet. When they do, we will send you a link to confirm."}
      </p>
      <p>
        <Link className="see-all" href="/latest">
          Read the latest stories
        </Link>
      </p>
    </EmailPage>
  );
}
