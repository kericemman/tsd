import assert from "node:assert/strict";
import test from "node:test";
import { validateEditorialDecisions } from "./editorial-decisions";
import type { EditorialException } from "./editorial-exceptions";

const warnings: EditorialException[] = [
  {
    id: "a".repeat(20),
    group: "Originality and legal review",
    message: "Context note",
    blocking: false,
  },
];

test("editor sign-off records one decision and note for every warning", () => {
  const result = validateEditorialDecisions(warnings, [
    {
      exceptionId: "a".repeat(20),
      disposition: "mitigated",
      note: "The editor added context to address this concern.",
    },
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].disposition, "mitigated");
});

test("editor sign-off rejects missing, duplicate, or extra warning decisions", () => {
  const valid = {
    exceptionId: "a".repeat(20),
    disposition: "accepted" as const,
    note: "This remaining risk is acceptable for publication.",
  };
  assert.throws(() => validateEditorialDecisions(warnings, []), /EDITORIAL_DECISIONS_REQUIRED/);
  assert.throws(
    () => validateEditorialDecisions(warnings, [valid, valid]),
    /EDITORIAL_DECISIONS_REQUIRED/,
  );
  assert.throws(
    () => validateEditorialDecisions(warnings, [valid, { ...valid, exceptionId: "b".repeat(20) }]),
    /EDITORIAL_DECISIONS_REQUIRED/,
  );
});
