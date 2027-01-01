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

/** Publishing touches the record too, so only a later day counts as an update for readers. */
export function wasUpdatedLater(publishedAt: string, updatedAt?: string): updatedAt is string {
  return Boolean(
    updatedAt &&
    new Date(updatedAt) > new Date(publishedAt) &&
    formatLongDate(updatedAt) !== formatLongDate(publishedAt),
  );
}
