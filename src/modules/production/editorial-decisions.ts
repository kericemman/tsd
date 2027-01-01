import { z } from "zod";
import type { EditorialException } from "./editorial-exceptions";

export const editorialDecisionSchema = z.object({
  exceptionId: z.string().regex(/^[a-f0-9]{20}$/),
  disposition: z.enum(["accepted", "mitigated"]),
  note: z.string().trim().min(10).max(300),
});

export type EditorialDecision = z.infer<typeof editorialDecisionSchema>;

export function validateEditorialDecisions(
  issues: EditorialException[],
  decisions: EditorialDecision[],
): EditorialDecision[] {
  const warnings = issues.filter((issue) => !issue.blocking);
  const parsed = z.array(editorialDecisionSchema).max(30).parse(decisions);
  const expected = new Set(warnings.map((issue) => issue.id));
  const actual = new Set(parsed.map((decision) => decision.exceptionId));
  if (actual.size !== parsed.length || actual.size !== expected.size) {
    throw new Error("EDITORIAL_DECISIONS_REQUIRED");
  }
  for (const id of expected) {
    if (!actual.has(id)) throw new Error("EDITORIAL_DECISIONS_REQUIRED");
  }
  return parsed;
}
