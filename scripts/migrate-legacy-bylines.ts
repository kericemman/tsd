import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";
import { connectMongoDB } from "../src/lib/mongodb";

loadEnvConfig(process.cwd());

const oldByline = "TDAG News Team";
const newByline = "Tech Stories Daily Team";
const apply = process.argv.includes("--apply");

async function main() {
  if (apply) {
    if (process.env.NODE_ENV === "production")
      throw new Error(
        "Production byline migration is blocked; use an approved deployment procedure.",
      );
    if (process.env.TSD_BYLINE_MIGRATION_APPROVED !== "true")
      throw new Error("Set TSD_BYLINE_MIGRATION_APPROVED=true only after owner approval.");
  }

  await connectMongoDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB unavailable");
  const articles = db.collection<{
    id?: string;
    slug?: string;
    headline?: string;
    authorName: string;
  }>("articles");
  const filter = { authorName: oldByline };
  const affected = await articles
    .find(filter, { projection: { id: 1, slug: 1, headline: 1, _id: 0 } })
    .toArray();

  console.log(
    JSON.stringify(
      { mode: apply ? "apply" : "dry-run", affectedCount: affected.length, records: affected },
      null,
      2,
    ),
  );
  if (apply && affected.length) {
    const result = await articles.updateMany(filter, { $set: { authorName: newByline } });
    console.log(
      JSON.stringify({ matchedCount: result.matchedCount, modifiedCount: result.modifiedCount }),
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Byline migration failed");
    process.exitCode = 1;
  })
  .finally(async () => mongoose.disconnect());
