import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeskEmpty, DeskHeader } from "@/components/newsroom-desk";
import { currentStaff } from "@/modules/newsroom/auth";
import { newsroomStoryCounts, searchNewsroomStories } from "@/modules/newsroom/store";
import type { StoryRecord } from "@/modules/newsroom/story";
import {
  countStoryView,
  resolveStoryView,
  statusLabels,
  storyViews,
} from "@/modules/newsroom/views";
import { categories } from "@/modules/publication/categories";
import { categoryLabel, formatStoryAge } from "@/modules/publication/presentation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stories", robots: { index: false, follow: false } };

const pageSize = 20;
const approvalStatuses = resolveStoryView("approvals").statuses;

function url(input: { view?: string; q?: string; category?: string; page?: number }) {
  const params = new URLSearchParams();
  if (input.view) params.set("view", input.view);
  if (input.q) params.set("q", input.q);
  if (input.category) params.set("category", input.category);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  return params.size ? `/newsroom?${params}` : "/newsroom";
}

function pictureFor(story: StoryRecord) {
  if (!story.hero) return null;
  return story.hero.mediaAssetId
    ? `/api/newsroom/media/${story.hero.mediaAssetId}/preview`
    : story.hero.src;
}

export default async function StoriesPage({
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
  const q = query.q?.trim().slice(0, 80) ?? "";
  const category = categories.some((item) => item.slug === query.category && item.slug !== "latest")
    ? query.category
    : undefined;
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const [result, counts] = await Promise.all([
    searchNewsroomStories({
      statuses: selected.statuses,
      query: q,
      category,
      page,
      limit: pageSize,
    }),
    newsroomStoryCounts(),
  ]);
  const isOwner = actor.role === "super_admin";
  const views = storyViews
    .map((view) => ({ ...view, count: countStoryView(counts, view.statuses) }))
    // These two are often empty, so they appear only when they hold something.
    .filter(
      (view) =>
        !["review", "scheduled"].includes(view.key) ||
        (view.key === "review" ? (counts.editorial_review ?? 0) : view.count) > 0 ||
        view.key === selected.key,
    );
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, result.total);
  return (
    <main className="newsroom-shell stories-page">
      <DeskHeader title="Stories" description="Every story, from first draft to published." />
      <nav className="nr-tabs" aria-label="Story status">
        {views.map((view) => (
          <Link
            key={view.key}
            href={url({ view: view.key, q, category })}
            aria-current={selected.key === view.key ? "page" : undefined}
          >
            {view.label} <span>{view.count}</span>
          </Link>
        ))}
      </nav>
      <form className="nr-filters" action="/newsroom" method="get" role="search">
        {selected.key !== "all" && <input type="hidden" name="view" value={selected.key} />}
        <label>
          <span className="sr-only">Search headlines</span>
          <input name="q" type="search" placeholder="Search headlines" defaultValue={q} />
        </label>
        <label>
          <span className="sr-only">Section</span>
          <select name="category" defaultValue={category ?? ""}>
            <option value="">All sections</option>
            {categories
              .filter((item) => item.slug !== "latest")
              .map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.label}
                </option>
              ))}
          </select>
        </label>
        <button type="submit" className="nr-button">
          Search
        </button>
        {(q || category) && <Link href={url({ view: selected.key })}>Clear</Link>}
      </form>
      {result.stories.length ? (
        <ul className="nr-stories">
          {result.stories.map((story) => {
            const live = ["published", "updated"].includes(story.status);
            const toApprove = isOwner && approvalStatuses.includes(story.status);
            const picture = pictureFor(story);
            return (
              <li key={story.id}>
                {picture ? (
                  <Image src={picture} alt="" width={160} height={107} unoptimized />
                ) : (
                  <span className="nr-no-picture" aria-hidden="true" />
                )}
                <div>
                  <h2>
                    <Link href={`/newsroom/story/${story.id}${toApprove ? "/review" : ""}`}>
                      {story.headline}
                    </Link>
                  </h2>
                  <p>
                    <span className="nr-status" data-status={story.status}>
                      {statusLabels[story.status]}
                    </span>
                    <span>{categoryLabel(story.category)}</span>
                    <time dateTime={story.updatedAt}>{formatStoryAge(story.updatedAt)}</time>
                  </p>
                </div>
                <div className="nr-row-actions">
                  {toApprove && (
                    <Link
                      className="nr-button nr-button-primary"
                      href={`/newsroom/story/${story.id}/review`}
                      aria-label={`Review ${story.headline}`}
                    >
                      Review
                    </Link>
                  )}
                  {live && (
                    <Link
                      className="nr-button"
                      href={`/article/${story.slug}`}
                      target="_blank"
                      aria-label={`View ${story.headline} on the website`}
                    >
                      View
                    </Link>
                  )}
                  <Link
                    className="nr-button"
                    href={`/newsroom/story/${story.id}`}
                    aria-label={`Edit ${story.headline}`}
                  >
                    Edit
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <DeskEmpty
          title={q || category ? "No story matches this search" : "No stories here"}
          detail={
            q || category
              ? "Try fewer words, or another section."
              : "Stories appear here when they reach this step."
          }
        />
      )}
      {result.total > pageSize && (
        <div className="nr-pages">
          <span>
            {first} to {last} of {result.total}
          </span>
          {page > 1 && (
            <Link
              className="nr-button"
              href={url({ view: selected.key, q, category, page: page - 1 })}
            >
              Newer
            </Link>
          )}
          {last < result.total && (
            <Link
              className="nr-button"
              href={url({ view: selected.key, q, category, page: page + 1 })}
            >
              Older
            </Link>
          )}
        </div>
      )}
    </main>
  );
}
