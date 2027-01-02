import { z } from "zod";

/**
 * The daily flow: trending stories are found, written by the researcher agent and checked by the
 * verifier agent without anyone stepping in. The owner then publishes and sends the daily email.
 */
export const dailySettingsSchema = z.object({
  enabled: z.boolean(),
  /** Hour of the day, Nairobi time, when stories are prepared. */
  runHour: z.number().int().min(0).max(23),
  storiesPerDay: z.number().int().min(1).max(6),
  covers: z.boolean(),
  /** Most the daily flow may spend on AI in one Nairobi day, in US cents. */
  dailyBudgetCents: z.number().int().min(0).max(1000),
});
export type DailySettings = z.infer<typeof dailySettingsSchema>;

export const defaultDailySettings: DailySettings = {
  enabled: false,
  runHour: 6,
  storiesPerDay: 5,
  covers: true,
  // The owner set USD 1 a day for text and pictures together on 2027-01-01.
  dailyBudgetCents: 100,
};

export type SourcePicture = { url: string; alt: string; publisher: string; pageUrl: string };

export type DailyItem = {
  id: string;
  title: string;
  /** The section the owner asked for, when the story was found for one. */
  topic?: string;
  candidateIds: string[];
  sourceNames: string[];
  /** Why this story was picked, in words the owner can read. */
  reason: string;
  status: "waiting" | "writing" | "ready" | "held" | "failed" | "published" | "skipped";
  storyId?: string;
  emailSummary?: string;
  /** What the verifier wants the owner to look at. */
  notes: string[];
  removedParagraphs: number;
  /** A picture from the story's own sources, used or offered as the cover. */
  sourcePicture?: SourcePicture;
  /** The scene for an AI cover, kept so that one can still be made later. */
  coverIdea?: string;
  error?: string;
  /** The owner's yes to one version. An edit after it makes the story wait for approval again. */
  approval?: { revision: number; at: string; by: string };
};

export type DailyEmail = {
  status: "queued" | "sending" | "sent" | "stopped";
  queuedAt: string;
  queuedBy: string;
  sent: number;
  failed: number;
  rounds: number;
  nextAttemptAt?: string;
  finishedAt?: string;
  error?: string;
};

export type DailyRun = {
  id: string;
  /** Nairobi calendar day, such as 2027-01-31. One run exists for each day. */
  day: string;
  status: "requested" | "running" | "ready" | "failed";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt?: string;
  readyAt?: string;
  notifiedAt?: string;
  error?: string;
  items: DailyItem[];
  email?: DailyEmail;
};

export function nairobiClock(now: Date): { day: string; hour: number } {
  // Nairobi is UTC+3 all year.
  const local = new Date(now.getTime() + 3 * 60 * 60_000).toISOString();
  return { day: local.slice(0, 10), hour: Number(local.slice(11, 13)) };
}

export const maxRunAttempts = 6;
/** A worker that has not reported progress for this long is treated as stopped. */
export const staleRunMs = 15 * 60_000;

/** Whether the worker should prepare stories now. */
export function dailyRunDue(
  settings: Pick<DailySettings, "enabled" | "runHour">,
  run: Pick<DailyRun, "status" | "attempts" | "updatedAt" | "nextAttemptAt"> | null,
  now: Date,
): boolean {
  if (!settings.enabled) return false;
  if (!run) return nairobiClock(now).hour >= settings.runHour;
  if (run.status === "requested") return true;
  if (run.status === "running") return now.getTime() - Date.parse(run.updatedAt) > staleRunMs;
  return (
    run.status === "failed" &&
    run.attempts < maxRunAttempts &&
    Boolean(run.nextAttemptAt && Date.parse(run.nextAttemptAt) <= now.getTime())
  );
}
