"use client";

import { useState } from "react";

export function AuthSubmitButton({
  pending,
  children,
  pendingLabel,
}: {
  pending?: boolean;
  children: React.ReactNode;
  pendingLabel: string;
}) {
  const [clickPending, setClickPending] = useState(false);
  const isPending = pending ?? clickPending;
  return (
    <button
      className="auth-submit"
      type="submit"
      disabled={isPending}
      onClick={(event) => {
        if (pending === undefined && event.currentTarget.form?.checkValidity())
          setClickPending(true);
      }}
    >
      {isPending ? pendingLabel : children}
    </button>
  );
}
