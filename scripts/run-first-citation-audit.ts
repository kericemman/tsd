import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { runCitationAudit } from "../src/modules/newsroom/citation-audit-store";
import { getStaffByEmail } from "../src/modules/newsroom/store";

loadEnvConfig(process.cwd());

async function main() {
  const owner = await getStaffByEmail("admin@news.thedigitalagame.com");
  if (!owner?.active || owner.role !== "super_admin") throw new Error("Active owner missing");
  const report = await runCitationAudit("5c304caf-b76d-4a6c-a38d-fda65341afe7", {
    id: owner.id,
    name: owner.name,
    role: owner.role,
    active: owner.active,
  });
  process.stdout.write(
    JSON.stringify(
      {
        id: report.id,
        storyId: report.storyId,
        revision: report.revision,
        findingKinds: report.findings.map((finding) => finding.kind),
        sources: report.sources.map(({ reachable, detail }) => ({ reachable, detail })),
      },
      null,
      2,
    ) + "\n",
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `Citation audit failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
