import { createHash, randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { loadEnvConfig } from "@next/env";
import { resolveR2Configuration } from "../src/modules/media/storage-config";

loadEnvConfig(process.cwd());

let stage = "configuration";

async function main() {
  const config = resolveR2Configuration();
  if (
    config.environment !== "development" ||
    config.publicBucket !== "tsd-public-media-dev" ||
    config.privateBucket !== "tsd-private-media-dev"
  )
    throw new Error("REFUSING_NON_DEVELOPMENT_R2_TEST");

  const id = randomUUID();
  const privateKey = `media/development/integration-probe/private-${id}.txt`;
  const publicKey = `media/development/integration-probe/public-${id}.txt`;
  const bytes = Buffer.from(`TSD R2 development integration probe ${id}\n`);
  const checksumSha256 = createHash("sha256").update(bytes).digest("hex");
  const client = new S3Client({
    endpoint: config.endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  let cleanupFailed = false;
  stage = "private-put";
  const outcomes: string[] = [];
  const checksumBase64 = Buffer.from(checksumSha256, "hex").toString("base64");

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: config.privateBucket,
        Key: privateKey,
        Body: bytes,
        ContentLength: bytes.byteLength,
        ContentType: "text/plain; charset=utf-8",
        ChecksumSHA256: checksumBase64,
        CacheControl: "private, no-store",
        Metadata: { assetid: id, environment: "development" },
      }),
    );
    stage = "private-head";
    const head = await client.send(
      new HeadObjectCommand({
        Bucket: config.privateBucket,
        Key: privateKey,
        ChecksumMode: "ENABLED",
      }),
    );
    if (
      head.ContentLength !== bytes.byteLength ||
      head.ContentType !== "text/plain; charset=utf-8" ||
      head.Metadata?.assetid !== id ||
      (head.ChecksumSHA256 && head.ChecksumSHA256 !== checksumBase64)
    )
      throw new Error("PRIVATE_HEAD_MISMATCH");
    outcomes.push("private put + head verification: passed");

    stage = "private-read";
    const privateResponse = await client.send(
      new GetObjectCommand({ Bucket: config.privateBucket, Key: privateKey }),
    );
    const privateRead = privateResponse.Body
      ? Buffer.from(await privateResponse.Body.transformToByteArray())
      : null;
    if (!privateRead?.equals(bytes)) throw new Error("PRIVATE_READ_MISMATCH");
    outcomes.push("private authenticated read: passed");

    stage = "public-put";
    await client.send(
      new PutObjectCommand({
        Bucket: config.publicBucket,
        Key: publicKey,
        Body: bytes,
        ContentLength: bytes.byteLength,
        ContentType: "text/plain; charset=utf-8",
        CacheControl: "public, max-age=31536000, immutable",
        Metadata: { probe: "true", environment: "development" },
      }),
    );
    outcomes.push("public dev-bucket put: passed");

    stage = "public-domain-read";
    const base = config.publicBaseUrl;
    if (!base) throw new Error("PUBLIC_MEDIA_BASE_URL_MISSING");
    const objectUrl = new URL(
      publicKey.split("/").map(encodeURIComponent).join("/"),
      `${base.replace(/\/$/, "")}/`,
    );
    const publicResponse = await fetch(objectUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const publicBody = Buffer.from(await publicResponse.arrayBuffer());
    if (publicResponse.status !== 200 || !publicBody.equals(bytes))
      throw new Error(`PUBLIC_DOMAIN_READ_FAILED_${publicResponse.status}`);
    if (!publicResponse.headers.get("cache-control")?.includes("immutable"))
      throw new Error("PUBLIC_CACHE_HEADER_MISSING");
    outcomes.push("public custom-domain HTTPS read + body + cache header: passed");

    stage = "private-public-denial";
    const privateUrl = new URL(
      privateKey.split("/").map(encodeURIComponent).join("/"),
      `${base.replace(/\/$/, "")}/`,
    );
    const privatePublicResponse = await fetch(privateUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (privatePublicResponse.status !== 404)
      throw new Error(
        `PRIVATE_OBJECT_EXPOSED_OR_UNEXPECTED_STATUS_${privatePublicResponse.status}`,
      );
    outcomes.push("private object denied on public media domain: passed (404)");
  } finally {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: config.publicBucket, Key: publicKey }));
    } catch {
      cleanupFailed = true;
    }
    try {
      await client.send(new DeleteObjectCommand({ Bucket: config.privateBucket, Key: privateKey }));
    } catch {
      cleanupFailed = true;
    }
    client.destroy();
  }

  if (cleanupFailed) throw new Error("R2_PROBE_CLEANUP_FAILED");
  outcomes.push("probe objects deleted: passed");
  for (const outcome of outcomes) console.log(outcome);
}

main().catch((error: unknown) => {
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const name = error instanceof Error ? error.name : "UnknownError";
  const providerCode = typeof record.Code === "string" ? record.Code : "";
  const message = error instanceof Error ? error.message : "";
  const cause =
    record.cause && typeof record.cause === "object"
      ? (record.cause as Record<string, unknown>)
      : {};
  const causeCode = typeof cause.code === "string" ? cause.code : "";
  const safeName = /^[A-Za-z0-9_]+$/.test(name) ? name : "UnknownError";
  const safeProviderCode = /^[A-Za-z0-9_]+$/.test(providerCode) ? providerCode : "none";
  const safeCauseCode = /^[A-Za-z0-9_]+$/.test(causeCode) ? causeCode : "none";
  const status =
    typeof record.$metadata === "object" && record.$metadata !== null
      ? (record.$metadata as Record<string, unknown>).httpStatusCode
      : undefined;
  const lowerMessage = message.toLowerCase();
  const category = /accessdenied|invalidaccesskey|signaturedoesnotmatch|forbidden/.test(
    lowerMessage,
  )
    ? "authorization"
    : /enotfound|eai_again|econnrefused|etimedout|fetch failed|socket/.test(lowerMessage)
      ? "network"
      : /timeout/.test(lowerMessage)
        ? "timeout"
        : "unclassified";
  console.error(
    `R2 dev verification failed at ${stage}: ${safeName}; provider=${safeProviderCode}; cause=${safeCauseCode}; category=${category}; http=${typeof status === "number" ? status : "none"}`,
  );
  process.exitCode = 1;
});
