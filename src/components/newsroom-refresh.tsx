"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export function NewsroomRefresh({ updatedAt }: { updatedAt: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const update = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - Date.parse(updatedAt)) / 60_000)));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [updatedAt]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh());
    }, 90_000);
    return () => window.clearInterval(timer);
  }, [router]);

  return (
    <div className="studio-sync" role="status" aria-live="polite">
      <span className="studio-sync-dot" aria-hidden="true" />
      <span>
        {pending
          ? "Updating newsroom…"
          : elapsed < 1
            ? "Updated just now"
            : `Updated ${elapsed} min ago`}
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
      >
        Refresh
      </button>
    </div>
  );
}
