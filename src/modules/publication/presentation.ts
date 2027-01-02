import { getCategory } from "./categories";

const typeLabels: Record<string, string> = {
  analysis: "Analysis",
  explainer: "Explainer",
  product_update: "Product update",
  opportunity: "Opportunity",
  research_report: "Research report",
};

/** Reader-facing section name, never the stored slug. */
export function categoryLabel(slug: string): string {
  return getCategory(slug)?.label ?? slug;
}

/** Plain news needs no label, and a type that repeats its section adds nothing. */
export function storyTypeLabel(type: string, category: string): string | undefined {
  if (type === "explainer" && category === "explainers") return undefined;
  if (type === "opportunity" && category === "opportunities") return undefined;
  return typeLabels[type];
}

const mediumDate = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "medium",
  timeZone: "Africa/Nairobi",
});
const longDate = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "long",
  timeZone: "Africa/Nairobi",
});
const fullDate = new Intl.DateTimeFormat("en-KE", {
  dateStyle: "full",
  timeZone: "Africa/Nairobi",
});

export const formatStoryDate = (value: string) => mediumDate.format(new Date(value));
export const formatLongDate = (value: string) => longDate.format(new Date(value));
export const formatEditionDate = (value: Date) => fullDate.format(value);

const clockTime = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Nairobi",
});
const dayNumber = (value: Date) => Math.floor((value.getTime() + 3 * 3_600_000) / 86_400_000);

/** How long ago a story came out. Days are counted in Nairobi; older stories show their date. */
export function formatStoryAge(value: string, now = new Date()): string {
  const published = new Date(value);
  const minutes = Math.floor((now.getTime() - published.getTime()) / 60_000);
  const days = dayNumber(now) - dayNumber(published);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (days === 0) return `${Math.floor(minutes / 60)} ${minutes < 120 ? "hr" : "hrs"} ago`;
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatStoryDate(value);
}

/** The publishing moment on the story page itself, where the exact time matters. */
export const formatStoryMoment = (value: string) =>
  `${formatLongDate(value)}, ${clockTime.format(new Date(value))}`;

/** Publishing touches the record too, so only a later day counts as an update for readers. */
export function wasUpdatedLater(publishedAt: string, updatedAt?: string): updatedAt is string {
  return Boolean(
    updatedAt &&
    new Date(updatedAt) > new Date(publishedAt) &&
    formatLongDate(updatedAt) !== formatLongDate(publishedAt),
  );
}

/**
 * The line under a picture. The newsroom keeps its own record of which pictures are AI-made;
 * readers see "Illustration", so drawn art is never mistaken for a photo of the event.
 */
export function pictureLine(caption = "", credit = ""): string {
  const [text, source] = [caption, credit].map((value) =>
    value
      .trim()
      .replace(
        /^AI[- ]generated (?:conceptual )?(?:illustration|image|picture|art)(?=\s*(?:·|$))/i,
        "Illustration",
      ),
  );
  if (!text || source.startsWith(text)) return source;
  return source ? `${text} · ${source}` : text;
}
