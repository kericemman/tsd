import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { newVisualPack, visualPrompt, visualReadiness, visualPackSchema } from "./visual";
import type { ProductionResearch } from "./research-contract";

const hash = "a".repeat(64);
test("visual stage requires an explicit editor decision", () => {
  const pack = newVisualPack(randomUUID(), hash, hash);
  assert.ok(visualReadiness(pack).length);
  const reviewed = visualPackSchema.parse({
    ...pack,
    status: "ready",
    decision: "not_needed",
    rationale: "The approved official cover explains the event.",
    reviewedBy: randomUUID(),
  });
  assert.deepEqual(visualReadiness(reviewed), []);
});

test("generated illustration cannot pass without provenance and review", () => {
  const base = newVisualPack(randomUUID(), hash, hash);
  const pending = visualPackSchema.parse({
    ...base,
    decision: "conceptual_illustration",
    status: "pending_review",
    assetId: randomUUID(),
    prompt: "Conceptual abstract diagram",
    model: "image-model",
    promptVersion: "conceptual-visual-v1",
    generatedAt: new Date().toISOString(),
    mimeType: "image/png",
    label: "TSD illustration",
  });
  assert.ok(visualReadiness(pending).length);
  const approved = visualPackSchema.parse({
    ...pending,
    status: "ready",
    reviewedBy: randomUUID(),
    reviewNote: "Clearly conceptual; accurately illustrates the mechanism.",
  });
  assert.deepEqual(visualReadiness(approved), []);
});

test("visual prompt explicitly rules out documentary impersonation", () => {
  const research = {
    event: { text: "A verified change to a software service." },
  } as ProductionResearch;
  const prompt = visualPrompt(research, "Abstract lock and code symbols showing secret detection.");
  assert.match(prompt, /never documentary evidence/i);
  assert.match(prompt, /No text, letters, logos/i);
  assert.match(prompt, /A verified change/);
});
