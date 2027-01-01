import { z } from "zod";

export type R2Configuration = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  publicBucket: string;
  privateBucket: string;
  publicBaseUrl?: string;
  environment: "development" | "staging" | "production";
  uploadMaxBytes: number;
};

const schema = z.object({
  R2_ACCOUNT_ID: z.string().trim().min(1),
  R2_ACCESS_KEY_ID: z.string().trim().min(1),
  R2_SECRET_ACCESS_KEY: z.string().trim().min(1),
  R2_ENDPOINT: z.string().trim().url().optional(),
  R2_PUBLIC_BUCKET: z.string().trim().min(3).max(63),
  R2_PRIVATE_BUCKET: z.string().trim().min(3).max(63),
  R2_PUBLIC_BASE_URL: z.string().trim().url().optional(),
  R2_ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),
  R2_UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(50_000_000).default(8_000_000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export function resolveR2Configuration(
  source: Record<string, string | undefined> = process.env,
): R2Configuration {
  const parsed = schema.safeParse(source);
  if (!parsed.success) throw new Error("R2_NOT_CONFIGURED");
  const value = parsed.data;
  if (value.R2_PUBLIC_BUCKET === value.R2_PRIVATE_BUCKET) throw new Error("R2_BUCKETS_MUST_DIFFER");
  const expectedBuckets = {
    development: ["tsd-public-media-dev", "tsd-private-media-dev"],
    staging: ["tsd-public-media-staging", "tsd-private-media-staging"],
    production: ["tsd-public-media", "tsd-private-media"],
  } as const;
  if (
    value.R2_PUBLIC_BUCKET !== expectedBuckets[value.R2_ENVIRONMENT][0] ||
    value.R2_PRIVATE_BUCKET !== expectedBuckets[value.R2_ENVIRONMENT][1]
  )
    throw new Error("R2_BUCKET_ENVIRONMENT_MISMATCH");
  const endpoint = value.R2_ENDPOINT ?? `https://${value.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const endpointUrl = new URL(endpoint);
  if (endpointUrl.protocol !== "https:") throw new Error("R2_HTTPS_REQUIRED");
  if (value.R2_PUBLIC_BASE_URL && new URL(value.R2_PUBLIC_BASE_URL).protocol !== "https:")
    throw new Error("R2_HTTPS_REQUIRED");
  if (
    (value.NODE_ENV === "production" && value.R2_ENVIRONMENT !== "production") ||
    (value.NODE_ENV !== "production" && value.R2_ENVIRONMENT === "production")
  )
    throw new Error("R2_ENVIRONMENT_MISMATCH");
  return {
    accountId: value.R2_ACCOUNT_ID,
    accessKeyId: value.R2_ACCESS_KEY_ID,
    secretAccessKey: value.R2_SECRET_ACCESS_KEY,
    endpoint,
    publicBucket: value.R2_PUBLIC_BUCKET,
    privateBucket: value.R2_PRIVATE_BUCKET,
    publicBaseUrl: value.R2_PUBLIC_BASE_URL,
    environment: value.R2_ENVIRONMENT,
    uploadMaxBytes: value.R2_UPLOAD_MAX_BYTES,
  };
}
