"use client";

import Link from "next/link";

export default function NewsroomError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="newsroom-shell desk-page newsroom-error">
      <p className="eyebrow">NEWSROOM</p>
      <h1>This page could not be loaded</h1>
      <p>
        Your saved work is still available. Try loading the page again or return to the dashboard.
      </p>
      <div className="newsroom-error-actions">
        <button type="button" onClick={reset}>
          Try again
        </button>
        <Link href="/newsroom">Go to dashboard</Link>
      </div>
    </main>
  );
}
