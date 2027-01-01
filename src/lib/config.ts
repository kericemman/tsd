import { z } from "zod";

const optionalSecret = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const configSchema = z.object({
  APP_URL: z.url().default("http://localhost:3000"),
  PUBLIC_SITE_URL: z.url().default("https://techstoriesdaily.com"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HEALTHCHECK_TOKEN: optionalSecret,
  MONGODB_URI: optionalSecret,
  REDIS_URL: optionalSecret,
  OPENAI_API_KEY: optionalSecret,
  AI_MODEL_FAST: z.string().default("gpt-6-luna"),
  AI_MODEL_REASONING: z.string().default("gpt-6.1-sol"),
  AI_MODEL_DEEP: z.string().default("gpt-6-astra"),
  AI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  AI_IMAGE_MODEL_QUALITY: z.string().default("gpt-image-2"),
  AI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).max(8192).default(1536),
  AI_VECTOR_INDEX: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
    .default("candidate_vector_v1"),
  AI_DAILY_CALL_LIMIT: z.coerce.number().int().min(1).max(10000).default(20),
  AI_DAILY_BUDGET_USD_CENTS: z.coerce.number().int().min(0).max(10000000).default(0),
  AI_MAX_REQUEST_COST_USD_CENTS: z.coerce.number().int().min(1).max(1000000).default(100),
  AI_MAX_INPUT_CHARS: z.coerce.number().int().min(1000).max(200000).default(30000),
  RESEND_API_KEY: optionalSecret,
  WHATCHIMP_API_KEY: optionalSecret,
  PAYSTACK_SECRET_KEY: optionalSecret,
  R2_ACCOUNT_ID: optionalSecret,
  R2_ACCESS_KEY_ID: optionalSecret,
  R2_SECRET_ACCESS_KEY: optionalSecret,
  R2_ENDPOINT: optionalSecret,
  R2_PUBLIC_BUCKET: optionalSecret,
  R2_PRIVATE_BUCKET: optionalSecret,
  R2_PUBLIC_BASE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.url().optional(),
  ),
  R2_ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),
  R2_UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(50_000_000).default(8_000_000),
});

export type AppConfig = z.infer<typeof configSchema>;

export function readConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse(source);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid application configuration: ${names}`);
  }
  return result.data;
}

export function requireConfig<K extends keyof AppConfig>(
  config: AppConfig,
  key: K,
): NonNullable<AppConfig[K]> {
  const value = config[key];
  if (!value) throw new Error(`Missing required configuration: ${key}`);
  return value as NonNullable<AppConfig[K]>;
}
