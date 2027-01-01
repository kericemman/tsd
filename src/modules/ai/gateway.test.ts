import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import {
  authorizeStructuredTask,
  runStructuredTask,
  type ScopedStructuredTaskAuthorization,
} from "./gateway";

function scopedAuthorization(
  productionId = "production-1",
  authorize: () => Promise<void> = async () => {},
): ScopedStructuredTaskAuthorization {
  return {
    kind: "production-research",
    productionId,
    stage: "research",
    authorize,
  };
}

test("global pause without a scoped authorization blocks before provider work", async () => {
  let providerCalls = 0;
  await assert.rejects(async () => {
    await authorizeStructuredTask({
      task: "productionResearch",
      subjectId: "production-1",
      globalGate: async () => {
        throw new Error("AUTOMATION_PAUSED");
      },
    });
    providerCalls += 1;
  }, /AUTOMATION_PAUSED/);
  assert.equal(providerCalls, 0);
});

test("the gateway does not reserve budget or call a provider when scoped authorization fails", async () => {
  let budgetReservations = 0;
  let providerCalls = 0;
  await assert.rejects(
    runStructuredTask(
      {
        task: "productionResearch",
        actorId: "editor-1",
        subjectId: "production-1",
        instructions: "Return a short research summary.",
        evidence: { source: "fixture" },
        schema: z.object({ summary: z.string() }),
        jsonSchema: { type: "object" },
        scopedAuthorization: scopedAuthorization("production-1", async () => {
          throw new Error("AUTOMATION_PAUSED");
        }),
      },
      {
        reserveCall: async () => {
          budgetReservations += 1;
        },
        createResponse: async () => {
          providerCalls += 1;
          return { id: "mock-response", status: "completed", output_text: '{"summary":"fixture"}' };
        },
        recordRun: async () => {},
      },
    ),
    /AUTOMATION_PAUSED/,
  );
  assert.equal(budgetReservations, 0);
  assert.equal(providerCalls, 0);
});

test("a valid scoped research authorization reaches only the mocked provider", async () => {
  let budgetReservations = 0;
  let providerCalls = 0;
  let providerStarted = 0;
  let runsRecorded = 0;
  const result = await runStructuredTask(
    {
      task: "productionResearch",
      actorId: "editor-1",
      subjectId: "production-1",
      instructions: "Return a short research summary.",
      evidence: { source: "fixture" },
      schema: z.object({ summary: z.string() }),
      jsonSchema: { type: "object" },
      scopedAuthorization: scopedAuthorization("production-1"),
      onProviderStart: async () => {
        providerStarted += 1;
      },
    },
    {
      reserveCall: async () => {
        budgetReservations += 1;
      },
      createResponse: async () => {
        providerCalls += 1;
        return {
          id: "mock-response",
          status: "completed",
          output_text: '{"summary":"Source-bound fixture result."}',
          usage: { input_tokens: 11, output_tokens: 7 },
        };
      },
      recordRun: async () => {
        runsRecorded += 1;
      },
    },
  );
  assert.deepEqual(result.value, { summary: "Source-bound fixture result." });
  assert.equal(budgetReservations, 1);
  assert.equal(providerStarted, 1);
  assert.equal(providerCalls, 1);
  assert.equal(runsRecorded, 1);
});

test("invalid structured output records field paths without retaining provider content", async () => {
  const recordedRuns: Array<Record<string, unknown>> = [];
  await assert.rejects(
    runStructuredTask(
      {
        task: "productionResearch",
        actorId: "editor-1",
        subjectId: "production-1",
        instructions: "Return a source-bound summary.",
        evidence: { source: "fixture" },
        schema: z.object({ summary: z.string().min(1) }),
        jsonSchema: { type: "object" },
        scopedAuthorization: scopedAuthorization("production-1"),
      },
      {
        reserveCall: async () => {},
        createResponse: async () => ({
          id: "mock-invalid-response",
          status: "completed",
          output_text: '{"summary":""}',
        }),
        recordRun: async (run) => {
          recordedRuns.push(run as unknown as Record<string, unknown>);
        },
      },
    ),
    /INVALID_MODEL_OUTPUT/,
  );
  assert.equal(recordedRuns.length, 1);
  assert.equal(recordedRuns[0].errorCode, "INVALID_MODEL_OUTPUT");
  assert.match(String(recordedRuns[0].diagnostic), /summary:too_small/);
  assert.equal(recordedRuns[0].providerRequestId, "mock-invalid-response");
  assert.doesNotMatch(JSON.stringify(recordedRuns[0]), /\"summary\":\"\"/);
});

test("authorization is rechecked immediately before the mocked provider call", async () => {
  let budgetReservations = 0;
  let providerCalls = 0;
  await assert.rejects(
    runStructuredTask(
      {
        task: "productionResearch",
        actorId: "editor-1",
        subjectId: "production-1",
        instructions: "Return a short research summary.",
        evidence: { source: "fixture" },
        schema: z.object({ summary: z.string() }),
        jsonSchema: { type: "object" },
        scopedAuthorization: scopedAuthorization("production-1"),
        onProviderStart: async () => {
          throw new Error("AUTOMATION_PAUSED");
        },
      },
      {
        reserveCall: async () => {
          budgetReservations += 1;
        },
        createResponse: async () => {
          providerCalls += 1;
          return { id: "mock-response", status: "completed", output_text: '{"summary":"fixture"}' };
        },
        recordRun: async () => {},
      },
    ),
    /AUTOMATION_PAUSED/,
  );
  assert.equal(budgetReservations, 1);
  assert.equal(providerCalls, 0);
});

test("a valid research-scoped authorization runs instead of the global pause gate", async () => {
  let scopedCalls = 0;
  let providerCalls = 0;
  await authorizeStructuredTask({
    task: "productionResearch",
    subjectId: "production-1",
    globalGate: async () => {
      throw new Error("global gate should not run for a scoped authorization");
    },
    scopedAuthorization: scopedAuthorization("production-1", async () => {
      scopedCalls += 1;
    }),
  });
  providerCalls += 1;
  assert.equal(scopedCalls, 1);
  assert.equal(providerCalls, 1);
});

test("a scoped authorization cannot be reused for another production record", async () => {
  let scopedCalls = 0;
  await assert.rejects(
    authorizeStructuredTask({
      task: "productionResearch",
      subjectId: "different-production",
      scopedAuthorization: scopedAuthorization("production-1", async () => {
        scopedCalls += 1;
      }),
    }),
    /AI_AUTHORIZATION_SUBJECT_MISMATCH/,
  );
  assert.equal(scopedCalls, 0);
});

test("a research authorization cannot be applied to another AI task", async () => {
  let scopedCalls = 0;
  await assert.rejects(
    authorizeStructuredTask({
      task: "candidateClassification",
      subjectId: "production-1",
      scopedAuthorization: scopedAuthorization("production-1", async () => {
        scopedCalls += 1;
      }),
    }),
    /AI_AUTHORIZATION_SCOPE_MISMATCH/,
  );
  assert.equal(scopedCalls, 0);
});

test("a malformed stage scope is rejected", async () => {
  const wrongStage = {
    ...scopedAuthorization(),
    stage: "draft",
  } as unknown as ScopedStructuredTaskAuthorization;
  await assert.rejects(
    authorizeStructuredTask({
      task: "productionResearch",
      subjectId: "production-1",
      scopedAuthorization: wrongStage,
    }),
    /AI_AUTHORIZATION_SCOPE_MISMATCH/,
  );
});

test("expired or revoked authorization remains denied by the production gate", async () => {
  for (const reason of ["expired", "revoked", "AUTOMATION_PAUSED"]) {
    let providerCalls = 0;
    await assert.rejects(async () => {
      await authorizeStructuredTask({
        task: "productionResearch",
        subjectId: "production-1",
        scopedAuthorization: scopedAuthorization("production-1", async () => {
          throw new Error(reason);
        }),
      });
      providerCalls += 1;
    }, new RegExp(reason));
    assert.equal(providerCalls, 0);
  }
});

test("each concurrent research execution performs its own scoped authorization", async () => {
  let scopedCalls = 0;
  await Promise.all(
    Array.from({ length: 4 }, () =>
      authorizeStructuredTask({
        task: "productionResearch",
        subjectId: "production-1",
        scopedAuthorization: scopedAuthorization("production-1", async () => {
          scopedCalls += 1;
        }),
      }),
    ),
  );
  assert.equal(scopedCalls, 4);
});
