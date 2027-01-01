import "server-only";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { resolveR2Configuration } from "./storage-config";

let client: S3Client | undefined;

function r2() {
  const config = resolveR2Configuration();
  client ??= new S3Client({
    endpoint: config.endpoint,
    region: "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  return { client, config };
}

function checksumBase64(checksumHex: string): string {
  return Buffer.from(checksumHex, "hex").toString("base64");
}

export async function putPrivateObject(input: {
  key: string;
  body: Uint8Array;
  contentType: string;
  checksumSha256: string;
  assetId: string;
}) {
  const { client, config } = r2();
  await client.send(
    new PutObjectCommand({
      Bucket: config.privateBucket,
      Key: input.key,
      Body: input.body,
      ContentLength: input.body.byteLength,
      ContentType: input.contentType,
      ChecksumSHA256: checksumBase64(input.checksumSha256),
      CacheControl: "private, no-store",
      Metadata: { assetid: input.assetId, environment: config.environment },
    }),
  );
  return { bucket: config.privateBucket };
}

export async function headPrivateObject(key: string) {
  const { client, config } = r2();
  const result = await client.send(
    new HeadObjectCommand({ Bucket: config.privateBucket, Key: key, ChecksumMode: "ENABLED" }),
  );
  return {
    contentLength: result.ContentLength ?? 0,
    contentType: result.ContentType ?? "application/octet-stream",
    checksumSha256: result.ChecksumSHA256
      ? Buffer.from(result.ChecksumSHA256, "base64").toString("hex")
      : undefined,
    assetId: result.Metadata?.assetid,
  };
}

export async function verifyPrivateObject(input: {
  key: string;
  assetId: string;
  sizeBytes: number;
  contentType: string;
  checksumSha256: string;
}): Promise<void> {
  const actual = await headPrivateObject(input.key);
  if (
    actual.contentLength !== input.sizeBytes ||
    actual.contentType !== input.contentType ||
    actual.assetId !== input.assetId ||
    (actual.checksumSha256 && actual.checksumSha256 !== input.checksumSha256)
  )
    throw new Error("R2_OBJECT_VERIFICATION_FAILED");
}

export async function readPrivateObject(key: string): Promise<Buffer | null> {
  const { client, config } = r2();
  const result = await client.send(
    new GetObjectCommand({ Bucket: config.privateBucket, Key: key }),
  );
  if (!result.Body) return null;
  const bytes = await result.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function signedPrivateReadUrl(key: string, expiresInSeconds = 300): Promise<string> {
  const { client, config } = r2();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: config.privateBucket, Key: key }), {
    expiresIn: Math.min(Math.max(expiresInSeconds, 30), 900),
  });
}

export async function signedPrivateUploadUrl(input: {
  key: string;
  contentType: string;
  contentLength: number;
  assetId: string;
  expiresInSeconds?: number;
}): Promise<string> {
  const { client, config } = r2();
  if (input.contentLength < 1 || input.contentLength > config.uploadMaxBytes)
    throw new Error("MEDIA_SIZE_LIMIT");
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: config.privateBucket,
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
      Metadata: { assetid: input.assetId, environment: config.environment },
      CacheControl: "private, no-store",
    }),
    { expiresIn: Math.min(Math.max(input.expiresInSeconds ?? 300, 30), 900) },
  );
}

export async function copyPrivateToPublic(input: { sourceKey: string; publicKey: string }) {
  const { client, config } = r2();
  await client.send(
    new CopyObjectCommand({
      Bucket: config.publicBucket,
      Key: input.publicKey,
      CopySource: `${config.privateBucket}/${input.sourceKey
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`,
      MetadataDirective: "COPY",
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
}

export async function deletePrivateObject(key: string): Promise<void> {
  const { client, config } = r2();
  await client.send(new DeleteObjectCommand({ Bucket: config.privateBucket, Key: key }));
}

export function publicMediaUrl(key: string): string {
  const { publicBaseUrl } = resolveR2Configuration();
  if (!publicBaseUrl) throw new Error("R2_PUBLIC_DELIVERY_UNCONFIGURED");
  const base = new URL(publicBaseUrl.endsWith("/") ? publicBaseUrl : `${publicBaseUrl}/`);
  return new URL(key.split("/").map(encodeURIComponent).join("/"), base).toString();
}
