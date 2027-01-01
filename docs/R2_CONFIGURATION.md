# Cloudflare R2 configuration runbook

## Required environment

Set these server-only values in the local environment or deployment secret manager. Never commit values or expose them in `NEXT_PUBLIC_*` variables.

```dotenv
R2_ENVIRONMENT=development
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_ENDPOINT=
R2_PUBLIC_BUCKET=tsd-public-media-dev
R2_PRIVATE_BUCKET=tsd-private-media-dev
R2_PUBLIC_BASE_URL=https://assets-dev.techstoriesdaily.com
R2_UPLOAD_MAX_BYTES=8000000
```

Leave `R2_ENDPOINT` blank to use the account endpoint built by the app. `R2_REGION` is not configured because the S3 client sets the Cloudflare R2 region to `auto`. The application enforces these bucket pairs: development `tsd-public-media-dev` / `tsd-private-media-dev`, staging `tsd-public-media-staging` / `tsd-private-media-staging`, and production `tsd-public-media` / `tsd-private-media`. The production runtime rejects a non-production `R2_ENVIRONMENT`; non-production rejects `production`.

## Cloudflare setup

1. The development buckets already exist: `tsd-public-media-dev` and `tsd-private-media-dev`. The private bucket remains private and both `r2.dev` endpoints are disabled.
2. Local `.env` now has nonblank account, endpoint, bucket, domain and credential fields. Values were checked only for presence, never printed. A disposable development-only object probe passed private put/head/read/delete, public-bucket put/delete, public custom-domain HTTPS read with the configured immutable cache header, and private-object denial (404) on the public host. Probe keys were deleted. The credential's Cloudflare token metadata/scope has not been independently inspected; the test proves it can access the two dev buckets used by the probe, not that it is denied from every other bucket.
3. Keep credentials out of chat and version control. Do not copy dev keys into production.
4. `npm run media:r2:verify-dev` repeats the guarded test and refuses to run unless the exact development bucket pair is configured. It creates random text-object keys and deletes them after the check.
5. Configuration and access-policy unit tests pass. The authenticated Next.js newsroom upload endpoint, MongoDB media record lifecycle, signed URL expiry, generated-visual upload and public promotion lifecycle have not been end-to-end tested against live services.

## Dedicated public delivery domain

The production and development public buckets are attached to `assets.techstoriesdaily.com` and `assets-dev.techstoriesdaily.com`. Cloudflare reports ownership and TLS active. Live HTTPS `HEAD` requests to both domains returned 404 for an absent object and passed certificate validation. A development object probe also verified HTTPS body delivery, immutable cache metadata and that an unrelated private-only probe key is not available from the public host. Keep private buckets unexposed.

Direct R2 development object operations and the public custom domain have now been verified. The public article route currently reads the private bucket through the application after the publication gate; `copyPrivateToPublic` is not called by the app and direct public-bucket delivery is not active in the article flow.

## Troubleshooting

- `R2_NOT_CONFIGURED`: check names are present without printing values; ensure both buckets differ.
- `R2_ENVIRONMENT_MISMATCH`: align `NODE_ENV` and `R2_ENVIRONMENT`; never point local development at production buckets.
- `R2_BUCKET_ENVIRONMENT_MISMATCH`: use the exact bucket pair for the configured environment.
- `R2_UPLOAD_FAILED`: check key scope, bucket names, account endpoint, network access and server logs. The API returns a generic error and keeps any failed Mongo metadata private.
- `R2_OBJECT_VERIFICATION_FAILED`: compare returned object size/type/asset metadata and checksum; retain the failed record and investigate before retrying.
- A successful typecheck/build is not live provider verification.
