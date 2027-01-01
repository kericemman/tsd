import { createHash } from "node:crypto";
import { canReceivePremiumWhatsApp, type PremiumEntitlement } from "./entitlement";

export type DeliveryStyle = "daily_brief" | "essential" | "active" | "breaking_only";
export type StorySignal = {
  id: string;
  kind: "story" | "daily_brief" | "opportunity";
  importance: number;
  breaking: boolean;
  topics: string[];
  personas: string[];
  regions: string[];
  opportunityType?: string;
};
export type RecipientSignal = {
  id: string;
  primaryPersona?: string;
  secondaryPersonas: string[];
  topics: string[];
  regions: string[];
  opportunityTypes: string[];
  entitlement: PremiumEntitlement;
  sentToday: number;
};
export type DeliveryDecision = {
  eligible: boolean;
  reason: string;
  score: number;
  idempotencyKey: string;
};

export function localHour(now: Date, timezone = "Africa/Nairobi"): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: timezone,
    }).format(now),
  );
}

export function premiumDeliveryDecision(
  story: StorySignal,
  recipient: RecipientSignal,
  templateVersion: string,
  now = new Date(),
): DeliveryDecision {
  const idempotencyKey = createHash("sha256")
    .update(`${story.id}:${recipient.id}:${templateVersion}`)
    .digest("hex");
  const base = { eligible: false, score: 0, idempotencyKey };
  if (!canReceivePremiumWhatsApp(recipient.entitlement, now.getTime()))
    return { ...base, reason: "No active, opted-in Premium WhatsApp entitlement" };
  if (localHour(now) >= 22 || localHour(now) < 7)
    return { ...base, reason: "Recipient quiet hours" };
  const style = recipient.entitlement.deliveryStyle as DeliveryStyle;
  const cap = style === "active" ? 4 : style === "essential" ? 2 : 1;
  if (recipient.sentToday >= cap) return { ...base, reason: "Daily delivery cap reached" };
  const personaMatch = [recipient.primaryPersona, ...recipient.secondaryPersonas].some(
    (value) => value && story.personas.includes(value),
  );
  const topicMatch = recipient.topics.some((value) => story.topics.includes(value));
  const regionMatch = recipient.regions.some((value) => story.regions.includes(value));
  const opportunityMatch =
    story.kind === "opportunity" &&
    Boolean(story.opportunityType && recipient.opportunityTypes.includes(story.opportunityType));
  const score = Math.min(
    100,
    Math.max(0, story.importance) * 0.5 +
      (personaMatch ? 20 : 0) +
      (topicMatch ? 20 : 0) +
      (regionMatch ? 10 : 0) +
      (opportunityMatch ? 20 : 0),
  );
  if (style === "daily_brief" && story.kind !== "daily_brief")
    return { ...base, score, reason: "Daily Brief only" };
  if (style === "breaking_only" && !story.breaking)
    return { ...base, score, reason: "Breaking alerts only" };
  if (style === "essential" && !story.breaking && score < 70)
    return { ...base, score, reason: "Below Essential relevance threshold" };
  if (style === "active" && !story.breaking && score < 40)
    return { ...base, score, reason: "Below Active relevance threshold" };
  return {
    eligible: true,
    reason: story.breaking ? "Breaking story" : `Relevant ${story.kind.replaceAll("_", " ")}`,
    score,
    idempotencyKey,
  };
}
