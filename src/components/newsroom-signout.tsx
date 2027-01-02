"use client";

import { send, useAction } from "@/components/newsroom-action";

export function NewsroomSignOut() {
  const { busy, act } = useAction();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        void act(async () => {
          await send("/api/newsroom/session", undefined, { method: "DELETE" });
          window.location.assign("/newsroom/sign-in");
        })
      }
    >
      Sign out
    </button>
  );
}
