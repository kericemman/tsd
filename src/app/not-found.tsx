import type { Metadata } from "next";
import Link from "next/link";
import { PageFrame, PageHeading, SectionDirectory } from "@/components/publication-ui";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <PageFrame>
      <PageHeading
        title="We can't find that page"
        description="The address may be wrong, or the story may have moved."
      />
      <div className="site-shell standard-content">
        <p className="page-actions">
          <Link href="/latest">See the latest stories</Link>
          <Link href="/search">Search the site</Link>
        </p>
        <SectionDirectory />
      </div>
    </PageFrame>
  );
}
