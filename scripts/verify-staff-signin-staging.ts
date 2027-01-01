import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";
import { hashPassword } from "../src/modules/newsroom/security";
import { createStaffUser, staffForSession } from "../src/modules/newsroom/store";
import { staffCookieName } from "../src/modules/newsroom/auth";
import { POST } from "../src/app/api/newsroom/session/route";

loadEnvConfig(process.cwd());

function signInRequest(email: string, password: string): Request {
  return new Request("http://localhost:3000/api/newsroom/session", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "same-origin",
    },
    body: new URLSearchParams({ email, password }),
  });
}

async function main(): Promise<void> {
  const configuredUri = process.env.MONGODB_URI;
  if (!configuredUri) throw new Error("MONGODB_URI is required");
  const databaseName = `tdag_signin_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const isolatedUri = new URL(configuredUri);
  if (!["mongodb:", "mongodb+srv:"].includes(isolatedUri.protocol))
    throw new Error("MONGODB_URI must use a MongoDB protocol");
  isolatedUri.pathname = `/${databaseName}`;
  process.env.MONGODB_URI = isolatedUri.toString();

  let db: NonNullable<typeof mongoose.connection.db> | undefined;
  try {
    await connectMongoDB();
    db = mongoose.connection.db ?? undefined;
    if (!db || db.databaseName !== databaseName)
      throw new Error("Sign-in verification database isolation failed");

    const email = `signin-fixture-${randomUUID()}@example.org`;
    const password = randomUUID() + randomUUID();
    const actor = await createStaffUser({
      email,
      name: "Disposable sign-in verification owner",
      role: "super_admin",
      passwordHash: await hashPassword(password),
    });

    const successfulResponse = await POST(signInRequest(email, password));
    assert.equal(successfulResponse.status, 303);
    assert.equal(
      new URL(successfulResponse.headers.get("location")!, "http://localhost").pathname,
      "/newsroom",
    );
    const cookie = successfulResponse.headers.get("set-cookie");
    assert.ok(cookie?.startsWith(`${staffCookieName}=`), "sign-in should set the staff cookie");
    const token = cookie?.slice(staffCookieName.length + 1).split(";", 1)[0];
    assert.ok(token, "staff cookie token should be present");
    const sessionActor = await staffForSession(token);
    assert.equal(sessionActor?.id, actor.id);
    assert.equal(sessionActor?.role, "super_admin");

    const failedResponse = await POST(signInRequest(email, `${password}-wrong`));
    assert.equal(failedResponse.status, 303);
    assert.equal(
      new URL(failedResponse.headers.get("location")!, "http://localhost").searchParams.get(
        "error",
      ),
      "credentials",
    );
    assert.equal(failedResponse.headers.get("set-cookie"), null);

    process.stdout.write(
      "Staff sign-in staging probe passed: isolated staff lookup, scrypt verification, rate-limit path, session cookie, session lookup, and wrong-password rejection.\n",
    );
  } finally {
    try {
      if (db && db.databaseName === databaseName) await db.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `Staff sign-in staging probe failed: ${error instanceof Error ? error.message : "Unknown error"}\n`,
  );
  process.exitCode = 1;
});
