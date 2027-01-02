import type { ReactNode } from "react";
import { PageFrame } from "@/components/publication-ui";

/** The plain pages a reader reaches from a newsletter email or after signing up. */
export function EmailPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PageFrame>
      <div className="site-shell email-page">
        <h1>{title}</h1>
        {children}
      </div>
    </PageFrame>
  );
}
