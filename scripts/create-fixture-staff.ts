import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { z } from "zod";
import { connectMongoDB } from "../src/lib/mongodb";
import { hashPassword } from "../src/modules/newsroom/security";

loadEnvConfig(process.cwd());

async function hiddenPassword(): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode)
    throw new Error("INTERACTIVE_TERMINAL_REQUIRED");
  process.stdout.write("Development staff password (12+ characters): ");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let password = "";
  try {
    for await (const chunk of process.stdin) {
      for (const character of chunk.toString()) {
        if (character === "\u0003") throw new Error("CANCELLED");
        if (character === "\r" || character === "\n") return password;
        if (character === "\u007f") password = password.slice(0, -1);
        else if (character >= " ") password += character;
      }
    }
    throw new Error("CANCELLED");
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write("\n");
  }
}

async function main() {
  const database = process.env.TSD_FIXTURE_DATABASE;
  if (
    process.env.NODE_ENV === "production" ||
    process.env.PUBLICATION_LIVE !== "false" ||
    !database ||
    !/^tsd_dev(?:_[a-z0-9_]+)?$/.test(database) ||
    !process.env.MONGODB_URI
  )
    throw new Error("EXPLICIT_DEVELOPMENT_DATABASE_AND_DISABLED_PUBLICATION_REQUIRED");
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.split("=", 2)));
  const email = z.email().parse(args["--email"]).toLowerCase();
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = "/" + database;
  process.env.MONGODB_URI = uri.toString();
  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db || db.databaseName !== database) throw new Error("DATABASE_MISMATCH");
  try {
    const existing = await db.collection("staffUsers").findOne({ email });
    if (process.argv.includes("--cleanup")) {
      if (!existing) return;
      if (existing.fixtureMarker !== "tsd-review-staff-v1" || existing.role !== "editor")
        throw new Error("ACCOUNT_COLLISION");
      await db.collection("staffSessions").deleteMany({ userId: existing.id });
      await db
        .collection("staffUsers")
        .deleteOne({ _id: existing._id, fixtureMarker: "tsd-review-staff-v1" });
      console.log("Removed the labelled development editor and its sessions.");
      return;
    }
    if (existing) {
      if (existing.fixtureMarker !== "tsd-review-staff-v1" || existing.role !== "editor")
        throw new Error("ACCOUNT_COLLISION");
      console.log("Development fixture editor already exists; unchanged.");
      return;
    }
    const passwordHash = await hashPassword(await hiddenPassword());
    // Insert the marker with the account so cleanup can identify it safely.
    const { randomUUID } = await import("node:crypto");
    await db.collection("staffUsers").createIndex({ email: 1 }, { unique: true });
    await db.collection("staffUsers").insertOne({
      id: randomUUID(),
      email,
      name: "TSD Development Editor",
      role: "editor",
      active: true,
      passwordHash,
      createdAt: new Date().toISOString(),
      fixtureMarker: "tsd-review-staff-v1",
    });
    console.log("Created development fixture editor.");
  } finally {
    await mongoose.disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error && /^[A-Z_]+$/.test(error.message)
      ? error.message
      : "Development staff provisioning failed",
  );
  process.exitCode = 1;
});
