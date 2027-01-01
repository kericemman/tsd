import { loadEnvConfig } from "@next/env";
import { spawn } from "node:child_process";

loadEnvConfig(process.cwd());
if (!process.env.MONGODB_URI || process.env.NODE_ENV === "production")
  throw new Error("Development configuration required");
const uri = new URL(process.env.MONGODB_URI);
uri.pathname = "/tsd_dev";
const child = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "3218"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      MONGODB_URI: uri.toString(),
      PUBLICATION_LIVE: "false",
      TSD_REVIEW_SERVER: "true",
      TSD_AUTOMATIC_DRAFT_ENABLED: "false",
    },
  },
);
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
process.on("SIGTERM", () => child.kill("SIGTERM"));
process.on("SIGINT", () => child.kill("SIGINT"));
