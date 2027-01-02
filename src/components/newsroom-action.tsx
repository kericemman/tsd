"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { actionMessage } from "@/modules/newsroom/action-messages";

/**
 * Every newsroom button that saves or changes something uses `useAction`, so they all behave the
 * same: the pressed button shows that it is working, then a notice says what happened.
 */
type Tone = "success" | "error" | "info";
type Notice = { id: number; tone: Tone; text: string };
type Outcome =
  | string
  | {
      text: string;
      tone?: Tone;
      /** Load the page again. The notice is shown after that. */
      reload?: boolean;
      /** Open another page. The notice is shown there. */
      go?: string;
    };

const storageKey = "tsd-newsroom-notice";
const none: Notice[] = [];
const listeners = new Set<() => void>();
let notices: Notice[] = none;
let nextId = 1;
let pressed: HTMLButtonElement | null = null;

function update(next: Notice[]) {
  notices = next;
  listeners.forEach((listener) => listener());
}
const dismiss = (id: number) => update(notices.filter((notice) => notice.id !== id));

export function notify(tone: Tone, text: string) {
  // The same message twice is one message; three are as many as anyone reads.
  update(
    [...notices.filter((notice) => notice.text !== text), { id: nextId++, tone, text }].slice(-3),
  );
}

function keepForNextPage(tone: Tone, text: string) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ tone, text }));
  } catch {
    // Without storage the page still loads; only the notice is lost.
  }
}

/** Calls a newsroom address and turns every kind of failure into words for the person. */
export async function send<T = Record<string, unknown>>(
  url: string,
  body?: unknown,
  { method = "POST", problems }: { method?: string; problems?: Record<string, string> } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "The newsroom could not be reached. Check your internet, then reload to see if it was saved.",
    );
  }
  const result = (await response.json().catch(() => ({}))) as {
    code?: string;
    fields?: { field: string }[];
    issues?: { path: (string | number)[] }[];
  };
  if (!response.ok)
    throw new Error(
      actionMessage(result.code, response.status, problems, [
        ...(result.fields ?? []).map((item) => item.field),
        ...(result.issues ?? []).map((item) => String(item.path[0] ?? "$")),
      ]),
    );
  return result as T;
}

/** With `refresh`, the page's data is fetched again after each action, and the button waits for it. */
export function useAction({ refresh = false }: { refresh?: boolean } = {}) {
  const router = useRouter();
  const [working, setWorking] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const running = useRef(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const busy = working || refreshing;

  useEffect(() => {
    if (busy) return;
    button.current?.removeAttribute("aria-busy");
    button.current = null;
  }, [busy]);

  const act = useCallback(
    async (work: () => Promise<Outcome | void>): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      button.current?.removeAttribute("aria-busy");
      button.current = pressed;
      pressed = null;
      button.current?.setAttribute("aria-busy", "true");
      setWorking(true);
      update(none);
      const slow = window.setTimeout(
        () => notify("info", "Still working. Please keep this page open."),
        10_000,
      );
      let leaving = false;
      try {
        const outcome = await work();
        window.clearTimeout(slow);
        update(none);
        if (!outcome) return true;
        const {
          text,
          tone = "success",
          reload,
          go,
        } = typeof outcome === "string" ? ({ text: outcome } as Exclude<Outcome, string>) : outcome;
        if (reload || go) {
          leaving = true;
          keepForNextPage(tone, text);
          if (go) window.location.assign(go);
          else window.location.reload();
        } else notify(tone, text);
        return tone !== "error";
      } catch (error) {
        window.clearTimeout(slow);
        update(none);
        notify("error", error instanceof Error ? error.message : actionMessage(undefined, 0));
        return false;
      } finally {
        // While the next page loads the button keeps showing that it is working.
        if (!leaving) {
          running.current = false;
          setWorking(false);
          if (refresh) startRefresh(() => router.refresh());
        }
      }
    },
    [refresh, router],
  );

  return { busy, act };
}

/** For plain forms that open the next page themselves. */
export function SubmitButton({
  children,
  working,
  ...props
}: { working: string } & Omit<React.ComponentProps<"button">, "type" | "onClick">) {
  const [sent, setSent] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const form = ref.current?.form;
    const start = () => setSent(true);
    // Coming back with the browser's Back button must not leave it stuck.
    const reset = () => setSent(false);
    form?.addEventListener("submit", start);
    window.addEventListener("pageshow", reset);
    return () => {
      form?.removeEventListener("submit", start);
      window.removeEventListener("pageshow", reset);
    };
  }, []);
  return (
    <button
      {...props}
      ref={ref}
      type="submit"
      disabled={props.disabled || sent}
      aria-busy={sent || undefined}
    >
      {sent ? working : children}
    </button>
  );
}

function NoticeCard({ notice }: { notice: Notice }) {
  const { id, tone, text } = notice;
  useEffect(() => {
    // Problems stay until they are read and closed.
    if (tone !== "success") return;
    const timer = window.setTimeout(() => dismiss(id), 7000);
    return () => window.clearTimeout(timer);
  }, [id, tone]);
  return (
    <div className="nr-notice" data-tone={tone}>
      <p>
        <strong>{tone === "success" ? "Done" : tone === "error" ? "Problem" : "Working"}</strong>
        {text}
      </p>
      <button type="button" onClick={() => dismiss(id)}>
        Close
      </button>
    </div>
  );
}

export function Notices() {
  const shown = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => notices,
    () => none,
  );
  useEffect(() => {
    try {
      const kept = sessionStorage.getItem(storageKey);
      sessionStorage.removeItem(storageKey);
      if (kept) {
        const { tone, text } = JSON.parse(kept) as Notice;
        notify(tone, text);
      }
    } catch {
      // Nothing was kept.
    }
    // Remembered so the right button can show that it is working. Pressing Enter in a form counts
    // too, because the browser then clicks its submit button.
    const remember = (event: MouseEvent) => {
      pressed = event.target instanceof Element ? event.target.closest("button") : null;
    };
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, []);
  const urgent = shown.filter((notice) => notice.tone === "error");
  const calm = shown.filter((notice) => notice.tone !== "error");
  return (
    <div className="nr-notices">
      <div role="alert">
        {urgent.map((notice) => (
          <NoticeCard key={notice.id} notice={notice} />
        ))}
      </div>
      <div role="status">
        {calm.map((notice) => (
          <NoticeCard key={notice.id} notice={notice} />
        ))}
      </div>
    </div>
  );
}
