"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { DailyItem, DailyRun, DailySettings } from "@/modules/daily/contracts";
import type { ArticleBlock, PublicSource } from "@/modules/publication/repository";

export type DailyStoryView = DailyItem & {
  story?: {
    id: string;
    slug: string;
    revision: number;
    headline: string;
    standfirst: string;
    category: string;
    blocks: ArticleBlock[];
    sources: PublicSource[];
    cover?: { src: string; alt: string; width: number; height: number };
  };
};
type RunView = Pick<DailyRun, "id" | "day" | "status" | "error" | "email"> & { isToday: boolean };
type Setup = {
  feeds: number;
  spentCents: number;
  subscribers: number;
  aiReady: boolean;
  emailReady: boolean;
  signupOpen: boolean;
  picturesReady: boolean;
  siteLive: boolean;
};

const problems: Record<string, string> = {
  DAILY_SWITCHED_OFF: "Daily stories are switched off.",
  DAILY_BUDGET_REQUIRED: "Set a daily AI limit above zero before switching this on.",
  DAILY_BUDGET_USED: "Today's AI limit is used up. Work continues tomorrow.",
  DAILY_ALREADY_RUNNING: "Stories are already being prepared.",
  DAILY_ALREADY_READY: "Today's stories are already here.",
  AI_BUDGET_EXCEEDED: "Today's limit on the number of AI requests is used up.",
  AI_MODEL_PRICE_UNVERIFIED:
    "The AI model in the server settings has no known price, so it is blocked.",
  "Missing required configuration: OPENAI_API_KEY": "The OpenAI key is missing on the server.",
  NO_NEW_STORIES: "No new stories were found yet. It tries again every 20 minutes.",
  STORIES_FAILED: "The AI service did not finish any story. It tries again in 20 minutes.",
  WORKER_STOPPED: "The background worker stopped several times while preparing stories.",
  PROVIDER_FAILURE: "The AI service did not answer.",
  INVALID_MODEL_OUTPUT: "The AI answer was not usable.",
  OUTPUT_TRUNCATED: "The AI answer was cut off.",
  UNSUPPORTED_SOURCE: "The draft cited a source that does not exist.",
  REVISION_CONFLICT: "This story changed after you opened the page. Read the new version first.",
  QUALITY_GATE: "This story has a problem to fix. Open it in the editor to see what.",
  PUBLICATION_NOT_LIVE: "The website is not live yet, so nothing can be published.",
  FORBIDDEN: "Only the owner can do this.",
  EMAIL_NOT_CONFIGURED: "Email sending is not set up on the server.",
  SOME_NOT_SENT: "Some emails could not be sent.",
};
const explain = (code: string) => problems[code] ?? "Something went wrong. Try again shortly.";

async function call(path: string, method: "POST" | "PATCH", body?: unknown) {
  const response = await fetch(`/api/newsroom/daily${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(explain((result as { code?: string }).code ?? ""));
  return result;
}

function plain(block: ArticleBlock): React.ReactNode {
  switch (block.kind) {
    case "heading":
      return <h3>{block.text}</h3>;
    case "paragraph":
      return <p>{block.parts.map((part) => part.text).join("")}</p>;
    case "quote":
      return <blockquote>{block.text}</blockquote>;
    case "callout":
      return <p>{block.parts.map((part) => part.text).join("")}</p>;
    case "list":
      return (
        <ul>
          {block.items.map((parts, index) => (
            <li key={index}>{parts.map((part) => part.text).join("")}</li>
          ))}
        </ul>
      );
    case "youtube":
      return (
        <figure>
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(block.videoId)}`}
            title={block.title}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
          <figcaption>
            {block.title} · {block.attribution}
          </figcaption>
        </figure>
      );
    case "media":
      return (
        <figure>
          <Image
            src={block.src.replace(/^\/api\/media\/(.+)$/, "/api/newsroom/media/$1/preview")}
            alt={block.alt}
            width={block.width}
            height={block.height}
            unoptimized
          />
          <figcaption>
            {block.caption} · {block.credit}
          </figcaption>
        </figure>
      );
  }
}

const stateLabel: Record<DailyItem["status"], string> = {
  waiting: "Waiting",
  writing: "Being written",
  ready: "Ready",
  held: "Held back",
  failed: "Not finished",
  published: "Published",
  skipped: "Skipped",
};

function hourLabel(hour: number) {
  return new Intl.DateTimeFormat("en-KE", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2027, 0, 1, hour)));
}

export function DailyDesk({
  settings,
  run,
  stories,
  setup,
}: {
  settings: DailySettings;
  run: RunView | null;
  stories: DailyStoryView[];
  setup: Setup;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [left, setLeft] = useState<string[]>([]);
  const [pictures, setPictures] = useState<string[]>([]);
  const ready = stories.filter((item) => item.status === "ready" && item.story);
  const chosen = ready.filter((item) => !left.includes(item.id));
  const others = stories.filter((item) => !ready.includes(item) && item.status !== "published");
  const published = stories.filter((item) => item.status === "published");
  const working = run?.status === "running" || run?.status === "requested";
  const sending = run?.email && ["queued", "sending"].includes(run.email.status);
  const canSend = setup.emailReady && setup.subscribers > 0 && !run?.email;

  useEffect(() => {
    if (!working && !sending) return;
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [working, sending, router]);

  async function act(work: () => Promise<string>) {
    setPending(true);
    setMessage("");
    try {
      setMessage(await work());
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : explain(""));
    } finally {
      setPending(false);
    }
  }

  const publish = (sendEmail: boolean) =>
    act(async () => {
      const result = (await call("/publish", "POST", {
        runId: run!.id,
        sendEmail,
        stories: chosen.map((item) => ({
          itemId: item.id,
          revision: item.story!.revision,
          useSourcePicture: pictures.includes(item.id),
        })),
      })) as {
        published: string[];
        problems: { itemId: string; code: string }[];
        emailQueued: boolean;
      };
      const count = `${result.published.length} published.`;
      if (result.problems.length)
        return `${count} ${result.problems
          .map((problem) => {
            const title = stories.find((item) => item.id === problem.itemId)?.title ?? "A story";
            return `“${title}” was not published: ${explain(problem.code)}`;
          })
          .join(" ")}${sendEmail ? " The email was not sent." : ""}`;
      return result.emailQueued ? `${count} The email is on its way.` : count;
    });

  const save = (values: DailySettings, done: string) =>
    act(async () => {
      await call("", "PATCH", values);
      return done;
    });

  const needs = [
    !setup.aiReady && "The OpenAI key is missing on the server (OPENAI_API_KEY).",
    !setup.siteLive &&
      "The website is not live yet, so stories can be read here but not published.",
    !setup.emailReady &&
      "Email sending is not set up (RESEND_API_KEY, RESEND_FROM_EMAIL and EMAIL_TOKEN_SECRET).",
    setup.emailReady && !setup.signupOpen && "Email signup is closed (EMAIL_SIGNUP_OPEN).",
    !setup.picturesReady &&
      "Picture storage is not set up (the R2 settings), so stories have no cover pictures.",
  ].filter((need): need is string => Boolean(need));

  return (
    <div className="daily-desk">
      <section className="daily-bar" aria-label="Status">
        <div>
          <strong>
            {!settings.enabled
              ? "Daily stories are off"
              : working
                ? "Preparing today's stories"
                : ready.length
                  ? `${ready.length} ${ready.length === 1 ? "story" : "stories"} ready to read`
                  : run?.isToday && run.status === "ready"
                    ? "Done for today"
                    : `Next stories at ${hourLabel(settings.runHour)}, Nairobi time`}
          </strong>
          <span>
            {setup.feeds} {setup.feeds === 1 ? "news feed" : "news feeds"} · {setup.subscribers}{" "}
            {setup.subscribers === 1 ? "subscriber" : "subscribers"} · AI today: up to USD{" "}
            {(setup.spentCents / 100).toFixed(2)} of {(settings.dailyBudgetCents / 100).toFixed(2)}
          </span>
        </div>
        {!settings.enabled ? (
          <button
            type="button"
            className="daily-primary"
            disabled={pending || !setup.feeds}
            onClick={() => save({ ...settings, enabled: true }, "Daily stories are on.")}
          >
            Switch on daily stories
          </button>
        ) : (
          !working &&
          !ready.length &&
          !published.length && (
            <button
              type="button"
              className="daily-primary"
              disabled={pending}
              onClick={() =>
                act(async () => {
                  await call("/run", "POST");
                  return "Started. This page updates by itself.";
                })
              }
            >
              Prepare stories now
            </button>
          )
        )}
      </section>

      <p className="daily-message" role="status">
        {message || (run?.isToday && run.error ? explain(run.error) : "")}
      </p>

      {setup.feeds < 3 && (
        <section className="daily-note">
          <p>
            Stories come from news feeds. A starter set of 8 Kenyan, African and global technology
            feeds is ready to add.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              act(async () => {
                const { added } = (await call("/sources", "POST")) as { added: number };
                return `${added} feeds added. The first stories arrive within a few minutes.`;
              })
            }
          >
            Add the starter feeds
          </button>
        </section>
      )}

      {ready.length > 0 && run && (
        <>
          {!run.isToday && (
            <p className="daily-message">These stories were prepared on {run.day}.</p>
          )}
          <div className="daily-stories">
            {ready.map((item) => {
              const story = item.story!;
              const included = !left.includes(item.id);
              return (
                <article key={item.id} className="daily-story" data-included={included}>
                  {story.cover && (
                    <Image
                      src={story.cover.src}
                      alt={story.cover.alt}
                      width={story.cover.width}
                      height={story.cover.height}
                      unoptimized
                    />
                  )}
                  <div className="daily-story-body">
                    <p className="daily-story-meta">
                      {story.category} · {item.reason}
                    </p>
                    <h2>{story.headline}</h2>
                    <p>{item.emailSummary}</p>
                    {item.notes.length > 0 ? (
                      <div className="daily-check">
                        <strong>The verifier wants you to look at this</strong>
                        <ul>
                          {item.notes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p className="daily-pass">The verifier found every part in the sources.</p>
                    )}
                    {item.removedParagraphs > 0 && (
                      <p className="daily-story-meta">
                        {item.removedParagraphs}{" "}
                        {item.removedParagraphs === 1 ? "paragraph was" : "paragraphs were"} removed
                        because the sources did not back{" "}
                        {item.removedParagraphs === 1 ? "it" : "them"}.
                      </p>
                    )}
                    <details>
                      <summary>Read the full story</summary>
                      <div className="daily-story-text">
                        <p className="daily-standfirst">{story.standfirst}</p>
                        {story.blocks.map((block) => (
                          <div key={block.id}>{plain(block)}</div>
                        ))}
                        <p className="daily-story-meta">Sources</p>
                        <ul>
                          {story.sources.map((source) => (
                            <li key={source.id}>
                              <a href={source.url} target="_blank" rel="noopener noreferrer">
                                {source.publisher}: {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </details>
                    {item.sourcePicture && setup.picturesReady && (
                      <label className="daily-tick">
                        <input
                          type="checkbox"
                          checked={pictures.includes(item.id)}
                          onChange={(event) =>
                            setPictures((current) =>
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id),
                            )
                          }
                        />
                        <span>
                          Add{" "}
                          <a
                            href={item.sourcePicture.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {item.sourcePicture.publisher}&apos;s picture
                          </a>{" "}
                          with credit. I have permission to use it.
                        </span>
                      </label>
                    )}
                    <div className="daily-story-actions">
                      <label className="daily-tick">
                        <input
                          type="checkbox"
                          checked={included}
                          onChange={(event) =>
                            setLeft((current) =>
                              event.target.checked
                                ? current.filter((id) => id !== item.id)
                                : [...current, item.id],
                            )
                          }
                        />
                        <span>Include</span>
                      </label>
                      <Link href={`/newsroom/story/${story.id}`}>Edit</Link>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          act(async () => {
                            await call("/skip", "POST", { runId: run.id, itemId: item.id });
                            return "Story skipped.";
                          })
                        }
                      >
                        Skip this story
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="daily-publish">
            <p>
              {canSend
                ? `The email goes to ${setup.subscribers} ${setup.subscribers === 1 ? "subscriber" : "subscribers"}.`
                : run.email
                  ? "Today's email already went out. These stories go on the website only."
                  : "Publishing puts the stories on the website. There is no one to email yet."}
            </p>
            {canSend && (
              <button
                type="button"
                className="daily-primary"
                disabled={pending || !setup.siteLive || !chosen.length}
                onClick={() => publish(true)}
              >
                Publish {chosen.length} and send email
              </button>
            )}
            <button
              type="button"
              className={canSend ? undefined : "daily-primary"}
              disabled={pending || !setup.siteLive || !chosen.length}
              onClick={() => publish(false)}
            >
              {canSend ? "Publish only" : `Publish ${chosen.length}`}
            </button>
          </div>
        </>
      )}

      {published.length > 0 && run && (
        <section className="daily-list">
          <h2>Published</h2>
          <ul>
            {published.map((item) => (
              <li key={item.id}>
                {item.story ? (
                  <Link href={`/article/${item.story.slug}`} target="_blank">
                    {item.story.headline}
                  </Link>
                ) : (
                  item.title
                )}
              </li>
            ))}
          </ul>
          {run.email ? (
            <p>
              {run.email.status === "sent"
                ? `Email sent to ${run.email.sent} ${run.email.sent === 1 ? "subscriber" : "subscribers"}.`
                : sending
                  ? `Sending the email. ${run.email.sent} sent so far${run.email.failed ? `, ${run.email.failed} will be tried again` : ""}.`
                  : `The email stopped after ${run.email.sent} sent and ${run.email.failed} not sent. ${explain(run.email.error ?? "")}`}
            </p>
          ) : (
            canSend &&
            !ready.length && (
              <button
                type="button"
                className="daily-primary"
                disabled={pending}
                onClick={() => publish(true)}
              >
                Send these by email to {setup.subscribers}
              </button>
            )
          )}
        </section>
      )}

      {others.length > 0 && (
        <section className="daily-list">
          <h2>Other stories</h2>
          <ul>
            {others.map((item) => (
              <li key={item.id}>
                <strong>{stateLabel[item.status]}</strong> {item.title}
                {item.error && item.status !== "skipped" && (
                  <small>{item.status === "held" ? item.error : explain(item.error)}</small>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {needs.length > 0 && (
        <section className="daily-list">
          <h2>Still to set up</h2>
          <ul>
            {needs.map((need) => (
              <li key={need}>{need}</li>
            ))}
          </ul>
        </section>
      )}

      <DailySettingsForm
        key={JSON.stringify(settings)}
        saved={settings}
        busy={pending}
        save={save}
      />
    </div>
  );
}

function DailySettingsForm({
  saved,
  busy,
  save,
}: {
  saved: DailySettings;
  busy: boolean;
  save: (values: DailySettings, done: string) => Promise<void>;
}) {
  const [values, setValues] = useState(saved);
  return (
    <details className="daily-settings">
      <summary>Settings</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(values, "Settings saved.");
        }}
      >
        <label>
          <span>Prepare stories at</span>
          <select
            value={values.runHour}
            onChange={(event) => setValues({ ...values, runHour: Number(event.target.value) })}
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Stories a day</span>
          <input
            type="number"
            min={1}
            max={6}
            required
            value={values.storiesPerDay}
            onChange={(event) =>
              setValues({ ...values, storiesPerDay: Number(event.target.value) })
            }
          />
        </label>
        <label>
          <span>Most to spend on AI a day (USD)</span>
          <input
            type="number"
            min={0}
            max={10}
            step={0.1}
            required
            value={values.dailyBudgetCents / 100}
            onChange={(event) =>
              setValues({
                ...values,
                dailyBudgetCents: Math.round(Number(event.target.value) * 100),
              })
            }
          />
        </label>
        <label className="daily-tick">
          <input
            type="checkbox"
            checked={values.covers}
            onChange={(event) => setValues({ ...values, covers: event.target.checked })}
          />
          <span>Make a cover picture for each story</span>
        </label>
        <div className="daily-story-actions">
          <button type="submit" className="daily-primary" disabled={busy}>
            Save settings
          </button>
          {saved.enabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => save({ ...saved, enabled: false }, "Daily stories are off.")}
            >
              Switch off daily stories
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
