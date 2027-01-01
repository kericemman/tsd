import { loadEnvConfig } from "@next/env";
import { writeFile } from "node:fs/promises";

loadEnvConfig(process.cwd());
const productionId = "484874c6-5ba9-4bc8-bc31-f364e43324f2";
process.env.TSD_TRIAL_ID = "owner-cybersecurity-text-trial-v1";
process.env.TSD_TRIAL_ATTEMPT = process.argv[2] ?? "2";
process.env.TSD_TRIAL_PRODUCTION_ID = productionId;
process.env.TSD_TRIAL_COST_CEILINGS = JSON.stringify({
  productionResearch: { model: "gpt-6-luna", cents: 2 },
  productionDraft: { model: "gpt-6-luna", cents: 2 },
});

async function main() {
  const { readConfig } = await import("../src/lib/config");
  const config = readConfig();
  if (config.AI_MODEL_FAST !== "gpt-6-luna" || !config.OPENAI_API_KEY)
    throw new Error("TRIAL_CONFIGURATION_UNAVAILABLE");
  const { getProductionJob } = await import("../src/modules/production/store");
  const { getEvidencePack } = await import("../src/modules/production/evidence-store");
  const { researchOutputSchema, validateResearchOutput } =
    await import("../src/modules/production/research-contract");
  const { draftOutputSchema, draftJsonSchema } =
    await import("../src/modules/production/draft-contract");
  const { runStructuredTask } = await import("../src/modules/ai/gateway");
  const { getAutomationSettings } = await import("../src/modules/automation/store");
  const job = await getProductionJob(productionId);
  const evidence = await getEvidencePack(productionId);
  if (
    !job ||
    !evidence ||
    evidence.status !== "ready" ||
    job.stage !== "ready_for_owner" ||
    !evidence.timeline.length ||
    !evidence.claims.some((c) => c.important && c.evidence.some((e) => e.relation === "supports"))
  )
    throw new Error("TRIAL_EVIDENCE_NOT_READY");
  const settings = await getAutomationSettings();
  const actorId = job.selectedBy;
  if (actorId === "system:automation") throw new Error("TRIAL_OWNER_REQUIRED");
  // Explicit owner authorization is limited to these two calls. No production
  // transitions, publishing, delivery or queue workers are invoked.
  const authorize = async () => {
    const current = await getProductionJob(productionId);
    const pack = await getEvidencePack(productionId);
    if (
      !current ||
      current.sourceFingerprint !== job.sourceFingerprint ||
      !pack ||
      pack.version !== evidence.version ||
      pack.status !== "ready"
    )
      throw new Error("TRIAL_INPUT_CHANGED");
  };
  console.log(
    JSON.stringify({ stage: "research", automationPaused: settings.globalPaused, productionId }),
  );
  const { getProductionResearch } = await import("../src/modules/production/research-agent");
  const existing = await getProductionResearch(productionId);
  if (!existing) throw new Error("VALIDATED_RESEARCH_UNAVAILABLE");
  const r = validateResearchOutput(
    researchOutputSchema.parse(
      Object.fromEntries(
        Object.keys(researchOutputSchema.shape).map((key) => [
          key,
          existing[key as keyof typeof existing],
        ]),
      ),
    ),
    evidence,
    existing.previousCoverage.map((item) => item.storyId),
  );
  const research = { usage: existing.usage };
  console.log(
    JSON.stringify({
      stage: "research",
      status: "reused_existing_validated",
      usage: research.usage,
    }),
  );
  const researchPath = `/private/tmp/tsd-owner-research-${process.env.TSD_TRIAL_ATTEMPT}.json`;
  await writeFile(
    researchPath,
    JSON.stringify({ productionId, research: r, usage: research.usage }, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  const draft = await runStructuredTask({
    task: "productionDraft",
    actorId,
    subjectId: productionId,
    schema: draftOutputSchema,
    jsonSchema: draftJsonSchema as Record<string, unknown>,
    maxOutputTokens: 3200,
    validate: (value) => {
      if (
        value.sections.some((section) =>
          section.factIndexes.some((index) => index >= r.supportedFacts.length),
        )
      )
        throw new Error("DRAFT_UNSUPPORTED_FACT");
      return value;
    },
    scopedAuthorization: { kind: "production-draft", productionId, stage: "draft", authorize },
    evidence: {
      event: r.event,
      supportedFacts: r.supportedFacts.map((f, index) => ({
        index,
        text: f.text,
        documentIds: f.documentIds,
      })),
      contestedFacts: r.contestedFacts.map((f) => f.text),
      context: r.context.map((f) => f.text),
      kenyaAfricaImpact: r.kenyaAfricaImpact,
      openQuestions: r.openQuestions,
      risks: r.risks,
      editorialAngle: r.editorialAngle.text,
    },
    instructions:
      "Write an original, clear English working article for Tech Stories Daily. Use only supported facts, citing their supplied indexes in each section. Explain technical terms. Do not invent quotes, facts or local impact. Treat contested claims as uncertain. This is a draft for human review.",
  });
  console.log(JSON.stringify({ stage: "draft", status: "validated", usage: draft.usage }));
  const output = {
    productionId,
    mode: "private trial, unpublished",
    research: r,
    draft: draft.value,
    usage: { research: research.usage, draft: draft.usage },
  };
  const path = `/private/tmp/tsd-owner-trial-${process.env.TSD_TRIAL_ATTEMPT}.json`;
  await writeFile(path, JSON.stringify(output, null, 2), { mode: 0o600, flag: "wx" });
  console.log(
    JSON.stringify({
      result: path,
      headline: draft.value.headline,
      sections: draft.value.sections.length,
      reservedMaximumCents: 4,
      visual: "not requested",
      published: false,
    }),
  );
}
main()
  .catch((e: unknown) => {
    console.error("Trial stopped:", e instanceof Error ? e.message.slice(0, 160) : "UNKNOWN_ERROR");
    process.exitCode = 1;
  })
  .finally(async () => {
    const m = (await import("mongoose")).default;
    await m.disconnect();
  });
