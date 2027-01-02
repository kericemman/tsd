import Link from "next/link";
import { EmailPage } from "@/components/email-page";

export const metadata = { title: "Choices saved", robots: { index: false, follow: false } };

export default function PreferencesSavedPage() {
  return (
    <EmailPage title="Your choices are saved">
      <p>Your next email will follow them.</p>
      <p>
        <Link className="see-all" href="/latest">
          Read the latest stories
        </Link>
      </p>
    </EmailPage>
  );
}
