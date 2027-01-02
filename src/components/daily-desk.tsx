"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { send, useAction } from "@/components/newsroom-action";
import type { DailyItem, DailyRun, DailySettings } from "@/modules/daily/contracts";
import { pictureLine } from "@/modules/publication/presentation";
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
    cover?: {
      src: string;
      alt: string;
      width: number;
      height: number;
      /** Undefined for a picture the owner chose in the editor. */
      from?: "source" | "ai";
      publisher?: string;
      pageUrl?: string;
    };
  };
};
type RunView = Pick<DailyRun, "id" | "day" | "status" | "error" | "email"> & { isToday: boolean };
type Setup = {
  feeds: number;
  spentCents: number;
  subscribers: number;
  waitingSignups: number;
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
  PICTURE_UNSUITABLE: "The source's picture could not be used: it is missing, too small or a logo.",
  SOME_NOT_SENT: "Some emails could not be sent.",
};
const explain = (code: string) => problems[code] ?? "Something went wrong. Try again shortly.";

const call = <T,>(path: string, method: "POST" | "PATCH", body?: unknown) =>
  send<T>(`/api/newsroom/daily${path}`, body, { method, problems });

type Parts = Extract<ArticleBlock, { kind: "paragraph" }>["parts"];
const words = (parts: Parts) =>
  parts.map((part, index) =>
    part.href && /^https?:/i.test(part.href) ? (
      <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );

function plain(block: ArticleBlock): React.ReactNode {
  switch (block.kind) {
    case "heading":
      return <h3>{block.text}</h3>;
    case "paragraph":
      return <p>{words(block.parts)}</p>;
    case "quote":
      return <blockquote>{block.text}</blockquote>;
    case "callout":
      return <p>{words(block.parts)}</p>;
    case "list":
      return (
        <ul>
          {block.items.map((parts, index) => (
            <li key={index}>{words(parts)}</li>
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
          <figcaption>{pictureLine(block.caption, block.credit)}</figcaption>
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
  skipped: "Left out",
};

function hourLabel(hour: number) {
  return new Intl.DateTimeFormat("en-KE", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2027, 0, 1, hour)));
}

function dayLabel(day: string) {
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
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
  const { busy: pending, act } = useAction({ refresh: true });
  const [openId, setOpenId] = useState<string>();
  const [pictures, setPictures] = useState<string[]>([]);
  const ready = stories.filter((item) => item.status === "ready" && item.story);
  // An approval counts for the version that was read, so an edited story waits again.
  const isApproved = (item: DailyStoryView) =>
    Boolean(item.story && item.approval?.revision === item.story.revision);
  const chosen = ready.filter(isApproved);
  const undecided = ready.length - chosen.length;
  // With nothing opened by hand, show the first story that still needs a decision.
  const current =
    ready.find((item) => item.id === openId) ?? ready.find((item) => !isApproved(item)) ?? ready[0];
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

  const publish = (sendEmail: boolean) =>
    act(async () => {
      const result = await call<{
        published: string[];
        problems: { itemId: string; code: string }[];
        emailQueued: boolean;
      }>("/publish", "POST", {
        runId: run!.id,
        sendEmail,
        stories: chosen.map((item) => ({
          itemId: item.id,
          revision: item.story!.revision,
          useSourcePicture: pictures.includes(item.id),
        })),
      });
      const count = `${result.published.length} published.`;
      if (result.problems.length)
        return {
          tone: "error" as const,
          text: `${count} ${result.problems
            .map((problem) => {
              const title = stories.find((item) => item.id === problem.itemId)?.title ?? "A story";
              return `“${title}” was not published: ${explain(problem.code)}`;
            })
            .join(" ")}${sendEmail ? " The email was not sent." : ""}`,
        };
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
      `Email sending is not set up (RESEND_API_KEY, RESEND_FROM_EMAIL and EMAIL_TOKEN_SECRET).${
        setup.waitingSignups
          ? ` ${setup.waitingSignups} ${setup.waitingSignups === 1 ? "person has" : "people have"} signed up and will get a confirmation email once it is.`
          : ""
      }`,
    !setup.signupOpen && "Email signup is closed (EMAIL_SIGNUP_OPEN).",
    !setup.picturesReady &&
      "Picture storage is not set up (the R2 settings), so stories have no cover pictures.",
  ].filter((need): need is string => Boolean(need));

  const approve = (item: DailyStoryView, approved: boolean) =>
    act(async () => {
      await call("/approve", "POST", {
        runId: run!.id,
        itemId: item.id,
        revision: item.story!.revision,
        approved,
      });
      if (!approved) {
        setOpenId(item.id);
        return "Approval taken back.";
      }
      // The next story waiting after this one, or the first one that still waits.
      const position = ready.indexOf(item);
      const next = [...ready.slice(position + 1), ...ready.slice(0, position)].find(
        (other) => !isApproved(other),
      );
      setOpenId((next ?? item).id);
      return next
        ? "Approved. Here is the next story."
        : "Approved. Every story is decided, so you can publish.";
    });
  const changeCover = (item: DailyStoryView, from: "source" | "ai") =>
    act(async () => {
      await call("/cover", "POST", {
        runId: run!.id,
        itemId: item.id,
        revision: item.story!.revision,
        from,
      });
      setOpenId(item.id);
      setPictures((ids) => ids.filter((id) => id !== item.id));
      return "The cover is changed. Look at it, then approve the story.";
    });
  const stepNow = working ? 1 : ready.length ? (undecided ? 2 : 3) : published.length ? 3 : 0;
  const steps = [
    {
      title: "Find",
      detail: `${setup.feeds} ${setup.feeds === 1 ? "news feed" : "news feeds"}`,
    },
    {
      title: "Write and check",
      detail: working
        ? "Working now"
        : stories.length
          ? `${ready.length + published.length} ${ready.length + published.length === 1 ? "story" : "stories"} finished`
          : "After finding",
    },
    {
      title: "You approve",
      detail: ready.length ? `${chosen.length} of ${ready.length} approved` : "Nothing waiting",
    },
    {
      title: "Publish and email",
      detail: published.length ? `${published.length} published` : "After you approve",
    },
  ];

  return (
    <div className="daily-desk">
      <ol className="daily-steps" aria-label="Today's steps">
        {steps.map((step, index) => (
          <li key={step.title} aria-current={index === stepNow ? "step" : undefined}>
            <strong>{step.title}</strong>
            <span>{step.detail}</span>
          </li>
        ))}
      </ol>

      <section className="daily-now" aria-label="Status">
        <p>
          <strong>
            {!settings.enabled
              ? "The daily run is off."
              : working
                ? "Preparing today's stories."
                : ready.length
                  ? undecided
                    ? `${undecided} ${undecided === 1 ? "story needs" : "stories need"} your approval.`
                    : "Everything is approved. You can publish."
                  : run?.isToday && run.status === "ready"
                    ? "Done for today."
                    : `The next stories come at ${hourLabel(settings.runHour)}.`}
          </strong>{" "}
          AI spending today: up to ${(setup.spentCents / 100).toFixed(2)} of $
          {(settings.dailyBudgetCents / 100).toFixed(2)}.
        </p>
        {!settings.enabled ? (
          <button
            type="button"
            className={ready.length ? "nr-button" : "nr-button nr-button-primary"}
            disabled={pending || !setup.feeds}
            onClick={() => save({ ...settings, enabled: true }, "Daily stories are on.")}
          >
            Switch on the daily run
          </button>
        ) : (
          !working &&
          !ready.length &&
          !published.length && (
            <button
              type="button"
              className="nr-button nr-button-primary"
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

      <p className="daily-message">{run?.isToday && run.error ? explain(run.error) : ""}</p>

      {setup.feeds < 3 && (
        <section className="daily-now">
          <p>
            Stories come from news feeds. A starter set of 8 Kenyan, African and global technology
            feeds is ready to add.
          </p>
          <button
            type="button"
            className="nr-button"
            disabled={pending}
            onClick={() =>
              act(async () => {
                const { added } = await call<{ added: number }>("/sources", "POST");
                return `${added} feeds added. The first stories arrive within a few minutes.`;
              })
            }
          >
            Add the starter feeds
          </button>
        </section>
      )}

      {current?.story && run && (
        <div className="daily-review">
          <article className="daily-story" key={current.id}>
            <p className="daily-meta">
              Story {ready.indexOf(current) + 1} of {ready.length} · {current.story.category} ·{" "}
              {current.reason}
            </p>
            <div className="daily-story-top">
              <div>
                <h2>{current.story.headline}</h2>
                <p>{current.story.standfirst}</p>
              </div>
              {current.story.cover && (
                <Image
                  src={current.story.cover.src}
                  alt={current.story.cover.alt}
                  width={current.story.cover.width}
                  height={current.story.cover.height}
                  unoptimized
                />
              )}
            </div>
            {setup.picturesReady && (
              <div className="daily-cover">
                {current.story.cover?.from === "source" ? (
                  <>
                    <p>
                      The cover is{" "}
                      <a
                        href={current.story.cover.pageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {current.story.cover.publisher}&apos;s picture
                      </a>
                      , shown with credit. Nobody has checked that you may use it.
                    </p>
                    <button
                      type="button"
                      className="nr-button"
                      disabled={pending}
                      onClick={() => void changeCover(current, "ai")}
                    >
                      Make an AI cover instead
                    </button>
                  </>
                ) : (
                  <>
                    {!current.story.cover && (
                      <button
                        type="button"
                        className="nr-button"
                        disabled={pending}
                        onClick={() => void changeCover(current, "ai")}
                      >
                        Make an AI cover
                      </button>
                    )}
                    {current.sourcePicture && (
                      <button
                        type="button"
                        className="nr-button"
                        disabled={pending}
                        onClick={() => void changeCover(current, "source")}
                      >
                        Use {current.sourcePicture.publisher}&apos;s picture as the cover
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
            {current.notes.length > 0 ? (
              <div className="daily-check">
                <strong>
                  {current.notes.length === 1 ? "Check this first" : "Check these first"}
                </strong>
                <ul>
                  {current.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="daily-pass">The checker found every part in the sources.</p>
            )}
            {current.removedParagraphs > 0 && (
              <p className="daily-meta">
                {current.removedParagraphs}{" "}
                {current.removedParagraphs === 1 ? "paragraph was" : "paragraphs were"} removed
                because the sources did not back {current.removedParagraphs === 1 ? "it" : "them"}.
              </p>
            )}
            <div className="daily-story-text">
              {current.story.blocks.map((block) => (
                <div key={block.id}>{plain(block)}</div>
              ))}
              <h3>Sources</h3>
              <ul>
                {current.story.sources.map((source) => (
                  <li key={source.id}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      {source.publisher}: {source.title}
                    </a>
                  </li>
                ))}
              </ul>
              {current.emailSummary && (
                <>
                  <h3>In the email</h3>
                  <p>{current.emailSummary}</p>
                </>
              )}
            </div>
            {current.sourcePicture &&
              setup.picturesReady &&
              current.story.cover?.from !== "source" && (
                <label className="nr-check">
                  <input
                    type="checkbox"
                    checked={pictures.includes(current.id)}
                    onChange={(event) =>
                      setPictures((ids) =>
                        event.target.checked
                          ? [...ids, current.id]
                          : ids.filter((id) => id !== current.id),
                      )
                    }
                  />
                  <span>
                    Add{" "}
                    <a href={current.sourcePicture.url} target="_blank" rel="noopener noreferrer">
                      {current.sourcePicture.publisher}&apos;s picture
                    </a>{" "}
                    with credit. I have permission to use it.
                  </span>
                </label>
              )}
            <div className="daily-actions">
              {isApproved(current) ? (
                <>
                  <span className="daily-pass">Approved</span>
                  <button
                    type="button"
                    className="nr-button"
                    disabled={pending}
                    onClick={() => void approve(current, false)}
                  >
                    Undo
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="nr-button nr-button-primary"
                  disabled={pending}
                  onClick={() => void approve(current, true)}
                >
                  {undecided > 1 ? "Approve and go to next" : "Approve"}
                </button>
              )}
              <Link className="nr-button" href={`/newsroom/story/${current.story.id}`}>
                Edit
              </Link>
              <button
                type="button"
                className="nr-button"
                disabled={pending}
                onClick={() =>
                  act(async () => {
                    await call("/skip", "POST", { runId: run.id, itemId: current.id });
                    setOpenId(undefined);
                    return "Left out. The draft stays in Stories.";
                  })
                }
              >
                Leave out
              </button>
            </div>
          </article>

          <aside className="daily-queue" aria-labelledby="daily-queue-title">
            <h2 id="daily-queue-title">
              {run.isToday ? "Today's stories" : `Prepared on ${dayLabel(run.day)}`}
            </h2>
            <ol>
              {ready.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={item.id === current.id ? "true" : undefined}
                    onClick={() => setOpenId(item.id)}
                  >
                    <strong>{item.story!.headline}</strong>
                    <span data-approved={isApproved(item)}>
                      {isApproved(item)
                        ? "Approved"
                        : item.id === current.id
                          ? "You are here"
                          : "Waiting"}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="daily-publish">
              {canSend && (
                <button
                  type="button"
                  className="nr-button nr-button-primary"
                  disabled={pending || !setup.siteLive || !chosen.length}
                  onClick={() => publish(true)}
                >
                  Publish {chosen.length || ""} and send email
                </button>
              )}
              <button
                type="button"
                className={canSend ? "nr-button" : "nr-button nr-button-primary"}
                disabled={pending || !setup.siteLive || !chosen.length}
                onClick={() => publish(false)}
              >
                {canSend ? "Publish only" : `Publish ${chosen.length || ""}`}
              </button>
              <p>
                {!chosen.length
                  ? "Approve a story to publish it. "
                  : undecided
                    ? "Only approved stories are published. "
                    : ""}
                {canSend
                  ? `The email goes to ${setup.subscribers} ${setup.subscribers === 1 ? "reader" : "readers"}. Each gets only the stories that match their choices.`
                  : run.email
                    ? "Today's email already went out, so these go on the website only."
                    : "No email is sent yet."}
              </p>
            </div>
          </aside>
        </div>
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
                className="nr-button nr-button-primary"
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
  save: (values: DailySettings, done: string) => Promise<boolean>;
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
        <label className="nr-check">
          <input
            type="checkbox"
            checked={values.covers}
            onChange={(event) => setValues({ ...values, covers: event.target.checked })}
          />
          <span>
            Add a cover to each story: the source&apos;s picture when there is one, or else an AI
            illustration
          </span>
        </label>
        <div className="daily-actions">
          <button type="submit" className="nr-button nr-button-primary" disabled={busy}>
            Save settings
          </button>
          {saved.enabled && (
            <button
              type="button"
              className="nr-button"
              disabled={busy}
              onClick={() => save({ ...saved, enabled: false }, "Daily stories are off.")}
            >
              Switch off the daily run
            </button>
          )}
        </div>
      </form>
    </details>
  );
}
