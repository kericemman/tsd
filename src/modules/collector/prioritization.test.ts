import assert from "node:assert/strict";
import test from "node:test";
import {
  candidatePriority,
  defaultAutomaticSelectionPolicy,
  eligibleForAutomaticResearch,
} from "./prioritization";

const now = Date.parse("2026-12-20T12:00:00.000Z");
const candidate = {
  region: "Kenya",
  sourceAuthority: "primary" as const,
  topics: ["fintech"],
  publishedAt: "2026-12-20T06:00:00.000Z",
  detectedAt: "2026-12-20T07:00:00.000Z",
  status: "new" as const,
};

test("candidate priority is explainable and prefers recent Kenya primary-source leads", () => {
  const priority = candidatePriority(candidate, now);
  assert.equal(priority.score, 100);
  assert.equal(priority.label, "high");
  assert.deepEqual(priority.factors, {
    geography: 30,
    authority: 30,
    freshness: 30,
    topicCoverage: 10,
  });
  assert.equal(priority.ageHours, 6);
});

test("unknown dates and unclear geography do not gain recency or regional points", () => {
  const priority = candidatePriority(
    {
      ...candidate,
      region: "Unknown",
      publishedAt: "invalid-date",
      detectedAt: "invalid-date",
    },
    now,
  );
  assert.equal(priority.factors.geography, 0);
  assert.equal(priority.factors.freshness, 0);
  assert.equal(priority.ageHours, null);
});

test("future publication dates do not receive freshness points", () => {
  const priority = candidatePriority(
    { ...candidate, publishedAt: "2026-12-21T12:00:00.000Z" },
    now,
  );
  assert.equal(priority.ageHours, null);
  assert.equal(priority.factors.freshness, 0);
});

test("automatic selection stays off by default and requires active eligible leads", () => {
  const policy = defaultAutomaticSelectionPolicy();
  assert.equal(eligibleForAutomaticResearch({ candidate, sourceActive: true, policy, now }), false);
  assert.equal(
    eligibleForAutomaticResearch({
      candidate,
      sourceActive: true,
      policy: { ...policy, enabled: true },
      now,
    }),
    true,
  );
  assert.equal(
    eligibleForAutomaticResearch({
      candidate,
      sourceActive: false,
      policy: { ...policy, enabled: true },
      now,
    }),
    false,
  );
});

test("automatic selection refuses rejected, stale and specialist-only leads", () => {
  const policy = { ...defaultAutomaticSelectionPolicy(), enabled: true };
  assert.equal(
    eligibleForAutomaticResearch({
      candidate: { ...candidate, status: "rejected" },
      sourceActive: true,
      policy,
      now,
    }),
    false,
  );
  assert.equal(
    eligibleForAutomaticResearch({
      candidate: {
        ...candidate,
        publishedAt: "2026-11-01T00:00:00.000Z",
        detectedAt: "2026-11-01T00:00:00.000Z",
      },
      sourceActive: true,
      policy,
      now,
    }),
    false,
  );
  assert.equal(
    eligibleForAutomaticResearch({
      candidate: { ...candidate, sourceAuthority: "specialist_secondary" },
      sourceActive: true,
      policy,
      now,
    }),
    false,
  );
});
