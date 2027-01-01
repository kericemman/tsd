import Link from "next/link";
import { redirect } from "next/navigation";
import { NewsroomActivityChart } from "@/components/newsroom-activity-chart";
import { currentStaff } from "@/modules/newsroom/auth";
import { newsroomDashboardData } from "@/modules/newsroom/dashboard";
import { canEdit } from "@/modules/newsroom/policy";
import { newsroomStoryCounts, searchNewsroomStories } from "@/modules/newsroom/store";
import { countStoryView, resolveStoryView, storyViews } from "@/modules/newsroom/views";
import { categories } from "@/modules/publication/categories";
import { DeskHeader } from "@/components/newsroom-desk";
import { NewsroomRefresh } from "@/components/newsroom-refresh";
import { AutomationRunConsole } from "@/components/automation-run-console";
import { getAutomationSettings } from "@/modules/automation/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Newsroom", robots: { index: false, follow: false } };

function url(input: { view?: string; q?: string; category?: string; page?: number }) {
  const params = new URLSearchParams();
  if (input.view) params.set("view", input.view);
  if (input.q) params.set("q", input.q);
  if (input.category) params.set("category", input.category);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  return params.size ? `/newsroom?${params}` : "/newsroom";
}

function localDate(value: string) {
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}

export default async function NewsroomPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    status?: string;
    q?: string;
    category?: string;
    page?: string;
  }>;
}) {
  const actor = await currentStaff();
  if (!actor) redirect("/newsroom/sign-in");
  const query = await searchParams;
  const selected = resolveStoryView(query.view, query.status);
  const isOverview = !query.view && !query.status;
  const q = query.q?.trim().slice(0, 80) ?? "";
  const category = categories.some((item) => item.slug === query.category && item.slug !== "latest")
    ? query.category
    : undefined;
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const [result, counts] = await Promise.all([
    searchNewsroomStories({ statuses: selected.statuses, query: q, category, page, limit: 10 }),
    newsroomStoryCounts(),
  ]);
  const [approvalResult, dashboard] = isOverview
    ? await Promise.all([
        searchNewsroomStories({
          statuses: ["ready_for_review", "owner_review", "approved"],
          limit: 3,
        }),
        newsroomDashboardData(),
      ])
    : [null, null];
  const isOwner = actor.role === "super_admin";
  const automation = isOverview && isOwner ? await getAutomationSettings() : null;
  const canOpenProduction = ["super_admin", "editor", "researcher"].includes(actor.role);
  const approvals = countStoryView(counts, ["ready_for_review", "owner_review", "approved"]);
  const published = countStoryView(counts, ["published", "updated"]);
  const drafts = countStoryView(counts, ["draft"]);
  const summary = [
    {
      label: isOwner ? "Needs your approval" : "Awaiting owner",
      value: approvals,
      note: "Stories at the decision stage",
      href: "/newsroom?view=approvals",
      focus: true,
    },
    {
      label: "In production",
      value: dashboard?.productionCount ?? 0,
      note: "Active story jobs",
      href: "/newsroom/production",
    },
    { label: "Drafts", value: drafts, note: "Stories in progress", href: "/newsroom?view=drafts" },
    {
      label: "Published",
      value: published,
      note: "Available on the site",
      href: "/newsroom?view=published",
    },
  ];
  const updatedAt = new Date().toISOString();
  const nextJob = dashboard?.attention[0] ?? dashboard?.production[0];
  const nextAction =
    isOwner && approvals
      ? {
          label: "Review the next story",
          href: "/newsroom?view=approvals",
          detail: `${approvals} awaiting your decision`,
        }
      : canOpenProduction && dashboard?.attentionCount
        ? {
            label: "Resolve a blocked story",
            href: `/newsroom/production/${dashboard.attention[0].id}`,
            detail: `${dashboard.attentionCount} production jobs need attention`,
          }
        : canOpenProduction && nextJob
          ? {
              label: "Continue story preparation",
              href: `/newsroom/production/${nextJob.id}`,
              detail: `${dashboard!.productionCount} active production jobs`,
            }
          : canOpenProduction
            ? {
                label: "Review incoming leads",
                href: "/newsroom/incoming",
                detail: "Choose a sourced story to prepare",
              }
            : {
                label: "Open the article library",
                href: "/newsroom?view=all",
                detail: "Find your next editorial task",
              };
  return (
    <main
      className={`newsroom-shell newsroom-dashboard studio-dashboard${isOverview ? "" : " desk-page desk-article-page"}`}
    >
      {isOverview ? (
        <header className="studio-page-head">
          <div>
            <p className="eyebrow">EDITORIAL WORKSPACE</p>
            <h1>Good to see you, {actor.name.split(" ")[0]}.</h1>
            <p>Here is the work waiting in the newsroom.</p>
          </div>
          <div className="studio-head-actions">
            <NewsroomRefresh updatedAt={updatedAt} />
            {canEdit(actor.role) && (
              <Link className="studio-new-story" href="/newsroom/new">
                + New story
              </Link>
            )}
          </div>
        </header>
      ) : (
        <DeskHeader
          label="STORY LIBRARY"
          title={selected.label}
          description="Find a story, open it for editing, or review its current decision stage."
          actions={canEdit(actor.role) ? <Link href="/newsroom/new">New story +</Link> : undefined}
        />
      )}
      {isOverview && dashboard && approvalResult && (
        <>
          {automation && <AutomationRunConsole initial={automation} />}
          <section className="studio-focus-banner" aria-label="Next recommended action">
            <div>
              <span className="studio-focus-label">START HERE</span>
              <h2>{nextAction.label}</h2>
              <p>{nextAction.detail}</p>
            </div>
            <Link href={nextAction.href}>{nextAction.label} →</Link>
          </section>
          {canOpenProduction && (
            <nav className="newsroom-start-links" aria-label="Discover coverage">
              <Link href="/newsroom/incoming">
                <strong>Topics</strong>
                <span>Explore incoming technology stories</span>
              </Link>
              <Link href="/newsroom/opportunities">
                <strong>Opportunities</strong>
                <span>Review jobs, grants and programmes</span>
              </Link>
            </nav>
          )}
          <section className="studio-stat-strip" aria-label="Live newsroom summary">
            {summary.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={item.focus ? "studio-stat studio-stat-focus" : "studio-stat"}
              >
                <span>{item.label}</span>
                <strong>{item.value}</strong>
                <small>{item.note}</small>
              </Link>
            ))}
          </section>
          <div className="studio-main-grid">
            <section className="studio-decision-panel" aria-labelledby="decision-heading">
              <div className="studio-panel-head">
                <div>
                  <p className="eyebrow">REVIEW QUEUE</p>
                  <h2 id="decision-heading">
                    {isOwner ? "Ready for your decision" : "Owner review queue"}
                  </h2>
                </div>
                <Link href="/newsroom?view=approvals">View all →</Link>
              </div>
              {approvalResult.stories.length ? (
                <ul className="studio-decision-list">
                  {approvalResult.stories.map((story) => (
                    <li key={story.id}>
                      <div>
                        <span className="studio-kicker">
                          {story.category.replaceAll("-", " ")} ·{" "}
                          {story.status.replaceAll("_", " ")}
                        </span>
                        <strong>{story.headline}</strong>
                        <small>Updated {localDate(story.updatedAt)}</small>
                      </div>
                      <Link
                        href={
                          isOwner
                            ? `/newsroom/story/${story.id}/review`
                            : `/newsroom/story/${story.id}`
                        }
                      >
                        {isOwner ? "Review →" : "Open story →"}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="studio-clear-state">
                  <span aria-hidden="true">✓</span>
                  <strong>No stories waiting for approval</strong>
                  <p>New decisions appear here when a story reaches owner review.</p>
                </div>
              )}
            </section>
            <section
              className="studio-decision-panel studio-work-panel"
              aria-labelledby="work-heading"
            >
              <div className="studio-panel-head">
                <div>
                  <p className="eyebrow">IN PROGRESS</p>
                  <h2 id="work-heading">Stories in preparation</h2>
                </div>
                {canOpenProduction && <Link href="/newsroom/production">View all →</Link>}
              </div>
              {canOpenProduction && (dashboard.attention.length || dashboard.production.length) ? (
                <ul className="studio-decision-list studio-work-list">
                  {[...dashboard.attention, ...dashboard.production].slice(0, 4).map((job) => (
                    <li key={job.id}>
                      <div>
                        <span className="studio-kicker">
                          {job.state === "needs_attention" || job.state === "failed"
                            ? "Needs attention"
                            : job.state === "running"
                              ? "In progress"
                              : "Ready to continue"}
                          {" · "}
                          {job.stage.replaceAll("_", " ")}
                        </span>
                        <strong>
                          {job.sourceSnapshots.find(
                            (source) => source.candidateId === job.selectedCandidateId,
                          )?.title ??
                            job.sourceSnapshots[0]?.title ??
                            "Selected story"}
                        </strong>
                        <small>Updated {localDate(job.updatedAt)}</small>
                      </div>
                      <Link href={`/newsroom/production/${job.id}`}>Open →</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="studio-clear-state">
                  <strong>
                    {canOpenProduction
                      ? "No active story jobs"
                      : "Production is handled by the editorial team"}
                  </strong>
                  <p>
                    {canOpenProduction
                      ? "Select a sourced lead to start a new production job."
                      : "Stories will appear here when they are ready for your role."}
                  </p>
                  {canOpenProduction && (
                    <Link href="/newsroom/incoming">Review incoming leads →</Link>
                  )}
                </div>
              )}
            </section>
          </div>
          <div className="studio-activity-row">
            <NewsroomActivityChart days={dashboard.activity} />
            <section className="studio-quick-panel" aria-labelledby="quick-heading">
              <p className="eyebrow">SHORTCUTS</p>
              <h2 id="quick-heading">Keep moving</h2>
              <nav aria-label="Common newsroom tasks">
                <Link href="/newsroom?view=drafts">
                  <span>Continue a draft</span>
                  <span aria-hidden="true">→</span>
                </Link>
                {canOpenProduction && (
                  <Link href="/newsroom/incoming">
                    <span>Check incoming leads</span>
                    <span aria-hidden="true">→</span>
                  </Link>
                )}
                {canOpenProduction && (
                  <Link href="/newsroom/sources">
                    <span>Review sources</span>
                    <span aria-hidden="true">→</span>
                  </Link>
                )}
                <Link href="/newsroom?view=published">
                  <span>See published stories</span>
                  <span aria-hidden="true">→</span>
                </Link>
              </nav>
            </section>
          </div>
        </>
      )}
      <section className="studio-articles" aria-labelledby="articles-heading">
        <div className="studio-panel-head studio-articles-head">
          <div>
            {isOverview && <p className="eyebrow">YOUR LIBRARY</p>}
            <h2 id="articles-heading">{isOverview ? "Articles" : selected.label}</h2>
          </div>
          <span>
            {result.total} {result.total === 1 ? "result" : "results"}
          </span>
        </div>
        <nav className="studio-tabs" aria-label="Article status">
          {storyViews.map((view) => (
            <Link
              key={view.key}
              href={url({ view: view.key, q, category })}
              aria-current={selected.key === view.key ? "page" : undefined}
            >
              {view.label} {isOverview && <span>{countStoryView(counts, view.statuses)}</span>}
            </Link>
          ))}
        </nav>
        <form className="studio-article-filters" action="/newsroom" method="get">
          {selected.key !== "all" && <input type="hidden" name="view" value={selected.key} />}
          <label>
            <span className="sr-only">Search story headlines</span>
            <input name="q" type="search" placeholder="Search story headlines" defaultValue={q} />
          </label>
          <label>
            <span className="sr-only">Filter by category</span>
            <select name="category" defaultValue={category ?? ""}>
              <option value="">All categories</option>
              {categories
                .filter((item) => item.slug !== "latest")
                .map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.label}
                  </option>
                ))}
            </select>
          </label>
          <button type="submit">Filter</button>
          {(q || category) && <Link href={url({ view: selected.key })}>Clear</Link>}
        </form>
        {result.stories.length ? (
          <div className="studio-table-scroll">
            <table className="studio-article-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.stories.map((story) => (
                  <tr key={story.id}>
                    <td>
                      <Link href={`/newsroom/story/${story.id}`}>{story.headline}</Link>
                      <small>By {story.authorName}</small>
                    </td>
                    <td>{story.category.replaceAll("-", " ")}</td>
                    <td>
                      <span className={`studio-status studio-status-${story.status}`}>
                        {story.status.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>{localDate(story.updatedAt)}</td>
                    <td>
                      <Link
                        href={
                          ["published", "updated"].includes(story.status)
                            ? `/article/${story.slug}`
                            : `/newsroom/story/${story.id}`
                        }
                        aria-label={`Open ${story.headline}`}
                      >
                        ↗
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="studio-table-empty">
            <strong>No matching stories</strong>
            <p>Try another search or status.</p>
          </div>
        )}
        <div className="studio-table-foot">
          <span>
            Showing {result.stories.length ? (page - 1) * 10 + 1 : 0}–
            {Math.min(page * 10, result.total)} of {result.total}
          </span>
          <div>
            {page > 1 && (
              <Link href={url({ view: selected.key, q, category, page: page - 1 })}>
                ← Previous
              </Link>
            )}
            {page * 10 < result.total && (
              <Link href={url({ view: selected.key, q, category, page: page + 1 })}>Next →</Link>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
