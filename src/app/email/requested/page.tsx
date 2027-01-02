import Link from "next/link";
import { PageFrame } from "@/components/publication-ui";
import { emailReady } from "@/modules/email/provider";

export const dynamic = "force-dynamic";
export const metadata = { title: "Thank you", robots: { index: false, follow: false } };

/** The same page for every address, so it never tells who is already subscribed. */
export default function EmailRequestedPage() {
  return (
    <PageFrame>
      <div className="site-shell home-first-story">
        <h1>Thank you for signing up</h1>
        <p>
          {emailReady()
            ? "We are sending you an email. Open the link in it to confirm your address."
            : "We have saved your address. The daily email has not started yet. When it does, we will send you a link to confirm."}
        </p>
        <p>
          <Link className="see-all" href="/latest">
            Read the latest stories
          </Link>
        </p>
      </div>
    </PageFrame>
  );
}
