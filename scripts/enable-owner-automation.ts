import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
async function main() {
  const { getAutomationSettings, updateAutomationSettings } =
    await import("../src/modules/automation/store");
  const { getStaffById } = await import("../src/modules/newsroom/store");
  const current = await getAutomationSettings();
  const owner = await getStaffById(current.updatedBy);
  if (!owner?.active || owner.role !== "super_admin") throw new Error("OWNER_ACCOUNT_UNAVAILABLE");
  const { id, version, updatedAt, updatedBy, ...values } = current;
  const next = await updateAutomationSettings(
    {
      expectedVersion: version,
      reason: "Owner authorized enabling bounded AI automation in Codex conversation.",
      values: {
        ...values,
        automationEnabled: true,
        globalPaused: false,
        paidAiExecutionEnabled: true,
        dailyAiBudgetCents: 100,
      },
    },
    owner,
  );
  console.log(
    JSON.stringify({
      globalPaused: next.globalPaused,
      paidAiExecutionEnabled: next.paidAiExecutionEnabled,
      totalBudgetCents: next.dailyAiBudgetCents,
      version: next.version,
      manualReviewRequired: next.manualReviewRequired,
    }),
  );
  await (await import("mongoose")).default.disconnect();
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : "ENABLE_FAILED");
  process.exitCode = 1;
});
