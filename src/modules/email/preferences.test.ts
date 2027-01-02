import assert from "node:assert/strict";
import test from "node:test";
import { categories } from "@/modules/publication/categories";
import {
  formFields,
  preferencesSchema,
  signupSchema,
  topicChoices,
  wantsStory,
  type EmailPreferences,
} from "./preferences";

const valid =
  "name=Jane+Wanjiru&email=+Jane%40Example.com&topics=ai&topics=fintech&topics=ai&regions=kenya&delivery=daily&consent=yes";
const parse = (query: string) => signupSchema.safeParse(formFields(new URLSearchParams(query)));
const firstError = (query: string) => parse(query).error?.issues[0].path[0];

test("a signup keeps every choice once and needs each part", () => {
  const input = parse(valid).data!;
  assert.equal(input.email, "jane@example.com");
  assert.deepEqual(input.topics, ["ai", "fintech"]);
  assert.equal(firstError(valid.replace("Jane+Wanjiru", "+")), "name");
  assert.equal(firstError(valid.replace("Jane+Wanjiru", "Win+https%3A%2F%2Fx.example")), "name");
  assert.equal(firstError(valid.replace("%40", "")), "email");
  assert.equal(firstError(valid.replaceAll(/&topics=\w+/g, "")), "topics");
  assert.equal(firstError(valid.replace("topics=ai", "topics=gossip")), "topics");
  assert.equal(firstError(valid.replace("&regions=kenya", "")), "regions");
  assert.equal(firstError(valid.replace("delivery=daily", "delivery=weekly")), "delivery");
  assert.equal(firstError(valid.replace("&consent=yes", "")), "consent");
});

test("all topics replaces single topics, and every topic is a real section", () => {
  const all = preferencesSchema.parse({
    topics: ["ai", "all"],
    regions: ["africa"],
    delivery: ["daily"],
  });
  assert.deepEqual(all.topics, ["all"]);
  const sections = new Set<string>(categories.map((category) => category.slug));
  assert.ok(topicChoices.every((topic) => sections.has(topic.value)));
});

test("readers get only the stories that match their choices", () => {
  const reader: EmailPreferences = {
    topics: ["fintech"],
    regions: ["east-africa"],
    delivery: ["daily"],
  };
  assert.equal(wantsStory(undefined, { section: "ai", region: "global" }), true);
  assert.equal(wantsStory(reader, { section: "fintech", region: "kenya" }), true);
  assert.equal(wantsStory(reader, { section: "fintech", region: "africa" }), false);
  assert.equal(wantsStory(reader, { section: "ai", region: "kenya" }), false);
  assert.equal(wantsStory(reader, { section: "kenya", region: "kenya" }), true);
  const opportunities: EmailPreferences = { ...reader, delivery: ["opportunities"] };
  assert.equal(wantsStory(opportunities, { section: "opportunities", region: "kenya" }), true);
  assert.equal(wantsStory(opportunities, { section: "fintech", region: "kenya" }), false);
  assert.equal(wantsStory(reader, { section: "opportunities", region: "kenya" }), false);
  assert.equal(
    wantsStory({ ...reader, topics: ["all"] }, { section: "ai", region: "kenya" }),
    true,
  );
});
