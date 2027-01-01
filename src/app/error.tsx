"use client";

import Link from "next/link";

export default function PublicError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="site-shell page-error" id="main-content">
      <h1>This page didn&apos;t load</h1>
      <p>Something went wrong on our side. Try again, or go back to the homepage.</p>
      <p className="page-actions">
        <button type="button" onClick={reset}>
          Try again
        </button>
        <Link href="/">Go to the homepage</Link>
      </p>
    </main>
  );
}
