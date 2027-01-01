import assert from "node:assert/strict";
import test from "node:test";
import { resolveR2Configuration } from "./storage-config";

const configured = {
  R2_ACCOUNT_ID: "account-1",
  R2_ACCESS_KEY_ID: "key-1",
  R2_SECRET_ACCESS_KEY: "secret-1",
  R2_PUBLIC_BUCKET: "tsd-public-media-dev",
  R2_PRIVATE_BUCKET: "tsd-private-media-dev",
  R2_ENVIRONMENT: "development",
  NODE_ENV: "test",
};

test("R2 config builds the account endpoint and separate buckets", () => {
  const config = resolveR2Configuration(configured);
  assert.equal(config.endpoint, "https://account-1.r2.cloudflarestorage.com");
  assert.equal(config.publicBucket, "tsd-public-media-dev");
  assert.equal(config.privateBucket, "tsd-private-media-dev");
});

test("R2 config rejects missing credentials without echoing values", () => {
  assert.throws(() => resolveR2Configuration({}), /R2_NOT_CONFIGURED/);
});

test("R2 config rejects a shared public and private bucket", () => {
  assert.throws(
    () => resolveR2Configuration({ ...configured, R2_PRIVATE_BUCKET: "tsd-public-media-dev" }),
    /R2_BUCKETS_MUST_DIFFER/,
  );
});

test("R2 bucket names are isolated by environment", () => {
  assert.throws(
    () => resolveR2Configuration({ ...configured, R2_PUBLIC_BUCKET: "tsd-public-media" }),
    /R2_BUCKET_ENVIRONMENT_MISMATCH/,
  );
});

test("production cannot use non-production storage", () => {
  assert.throws(
    () => resolveR2Configuration({ ...configured, NODE_ENV: "production" }),
    /R2_ENVIRONMENT_MISMATCH/,
  );
});

test("R2 endpoints and public bases must use HTTPS", () => {
  assert.throws(
    () => resolveR2Configuration({ ...configured, R2_ENDPOINT: "http://localhost:9000" }),
    /R2_HTTPS_REQUIRED/,
  );
});
