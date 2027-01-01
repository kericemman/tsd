import { loadEnvConfig } from "@next/env";
import { resetSuperAdminPassword } from "../src/modules/newsroom/store";
import { hashPassword } from "../src/modules/newsroom/security";

loadEnvConfig(process.cwd());

function readHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode)
    throw new Error("Run this command in an interactive terminal");

  return new Promise((resolve, reject) => {
    let value = "";
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer | string) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish(new Error("Canceled"));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    };

    process.stdout.write(prompt);
    process.stdin.setEncoding("utf8");
    process.stdin.setRawMode(true);
    process.stdin.on("data", onData);
    process.stdin.resume();
  });
}

async function main() {
  console.log("This resets the existing super-admin password and signs out its active sessions.");
  const password = await readHidden("New password (12+ characters): ");
  const confirmation = await readHidden("Confirm new password: ");
  if (password !== confirmation) throw new Error("Passwords do not match");

  const passwordHash = await hashPassword(password);
  const email = await resetSuperAdminPassword(passwordHash);
  console.log(`Super-admin password reset for ${email}. Existing sessions were revoked.`);
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error &&
    [
      "Canceled",
      "Passwords do not match",
      "Password must be 12–1024 characters",
      "No super-admin account was found",
      "More than one super-admin account was found",
      "Super-admin account changed during recovery",
      "Run this command in an interactive terminal",
    ].includes(error.message)
      ? error.message
      : "Password reset failed. Check the MongoDB connection and try again.";
  console.error(message);
  process.exitCode = 1;
});
