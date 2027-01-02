import { z } from "zod";
import type { EmailSubscriber } from "./store";

/**
 * What a reader of the free newsletter wants to receive. This is separate from Premium: it never
 * grants or checks paid access. Safe to import in the browser.
 */
export const topicChoices = [
  { value: "ai", label: "Artificial Intelligence" },
  { value: "startups", label: "Startups and Innovation" },
  { value: "fintech", label: "Fintech" },
  { value: "cybersecurity", label: "Cybersecurity" },
  { value: "business", label: "Business and Enterprise Technology" },
  { value: "developers", label: "Software and Development" },
  { value: "products", label: "Consumer Technology" },
  { value: "telecoms", label: "Telecommunications" },
  { value: "policy", label: "Technology Policy and Regulation" },
  { value: "opportunities", label: "Technology Opportunities" },
] as const;
export const allTopics = "all";

export const regionChoices = [
  { value: "kenya", label: "Kenya" },
  { value: "east-africa", label: "East Africa" },
  { value: "africa", label: "Africa" },
  { value: "global", label: "Global technology" },
] as const;

/**
 * Only what the newsletter can really send. Add the weekly roundup and breaking news here once
 * something sends them.
 */
export const deliveryChoices = [
  { value: "daily", label: "Daily technology briefing" },
  { value: "opportunities", label: "Technology opportunities" },
] as const;

export type Region = (typeof regionChoices)[number]["value"];
type Topic = (typeof topicChoices)[number]["value"] | typeof allTopics;
type Delivery = (typeof deliveryChoices)[number]["value"];

const values = <T extends string>(choices: readonly { value: T }[]) =>
  choices.map((choice) => choice.value) as [T, ...T[]];
const picked = <T extends string>(options: [T, ...T[]], message: string) =>
  z
    .array(z.enum(options, "Choose from the list."))
    .min(1, message)
    .transform((list) => [...new Set(list)]);

export const preferencesSchema = z.object({
  topics: picked<Topic>(
    [allTopics, ...values(topicChoices)],
    "Choose at least one topic.",
  ).transform((list): Topic[] => (list.includes(allTopics) ? [allTopics] : list)),
  regions: picked<Region>(values(regionChoices), "Choose at least one region."),
  delivery: picked<Delivery>(values(deliveryChoices), "Choose at least one newsletter."),
});
export type EmailPreferences = z.infer<typeof preferencesSchema>;

export const signupSchema = preferencesSchema.extend({
  name: z
    .string()
    .trim()
    .min(2, "Enter your full name.")
    .max(100, "Use a shorter name.")
    .regex(/^[^<>\p{Cc}]*$/u, "Use letters only in your name.")
    .refine((name) => !/:\/\/|www\./i.test(name), "Use letters only in your name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address.").max(254, "Enter a valid email address.")),
  consent: z.literal("yes", "Tick the box to agree to receive our emails."),
});
export type SignupInput = z.infer<typeof signupSchema>;

/** Reads the fields of a submitted form, for the schemas above. */
export function formFields(form: URLSearchParams) {
  return {
    name: form.get("name") ?? "",
    email: form.get("email") ?? "",
    consent: form.get("consent") ?? "",
    topics: form.getAll("topics"),
    regions: form.getAll("regions"),
    delivery: form.getAll("delivery"),
  };
}

const topicValues = new Set<string>(values(topicChoices));
/** A wider region includes the smaller ones inside it. */
const includes: Record<Region, Region[]> = {
  kenya: ["kenya"],
  "east-africa": ["kenya", "east-africa"],
  africa: ["kenya", "east-africa", "africa"],
  global: ["global"],
};

/** Whether a story belongs in this reader's email. Readers without saved choices get everything. */
export function wantsStory(
  preferences: EmailSubscriber["preferences"],
  story: { section: string; region: Region },
): boolean {
  if (!preferences) return true;
  const { topics, regions, delivery } = preferences;
  if (!regions.some((region) => includes[region].includes(story.region))) return false;
  if (delivery.includes("opportunities") && story.section === "opportunities") return true;
  if (!delivery.includes("daily")) return false;
  // Sections such as Kenya and Explainers are not topics, so only the region decides there.
  return (
    topics.includes(allTopics) ||
    !topicValues.has(story.section) ||
    (topics as string[]).includes(story.section)
  );
}
