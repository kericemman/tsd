# TSD media storage architecture

## Responsibilities

- MongoDB `mediaAssets` stores identity, R2 object keys, upload and processing state, checksum, dimensions, story relationship, attribution, rights, review decision, AI provenance and archive state.
- Cloudflare R2 stores binary originals and optimized derivatives. All SDK access is server-only in `src/modules/media/r2-storage.ts`.
- Next.js route handlers authorize uploads and newsroom previews. Public article media passes through `/api/media/{assetId}`, which checks both the media approval state and a published article reference before reading the object.
- Existing generated visuals in GridFS remain readable. New generated visuals and newsroom uploads use R2.

## Object key format

Keys use `media/{environment}/{kind}/{uuid}/{variant}.{extension}`. Keys contain no article title, staff identifier, source description, or client-provided path. Uploads preserve the submitted source privately and create an oriented WebP derivative.

## Bucket policy

Configure separate private and public buckets for each environment. Keep both buckets private at account setup. Current application delivery reads from private R2 through a publication-gated route; `copyPrivateToPublic` and `R2_PUBLIC_BASE_URL` prepare the later public-bucket/domain cutover. Do not make either bucket public until the Cloudflare policy and delivery-domain plan are reviewed.

## Upload and approval lifecycle

1. An active newsroom editor uploads JPEG, PNG, or WebP with provenance and rights metadata.
2. The server checks declared size, signature, decoder format, pixel count and dimensions; Sharp rotates from EXIF and creates WebP.
3. The original and derivative are written to private R2 and checked with `HeadObject` against size, content type, asset id and checksum when supplied by the provider.
4. MongoDB metadata remains private and pending editorial rights review.
5. A reviewer records approval or rejection and a review note. Changes to provenance reset approval.
6. Stories store stable asset IDs and `/api/media/{uuid}` paths. Publishing and scheduling require managed media to be ready and approved.
7. Public delivery requires a published article reference, approved asset, ready processing state and a managed R2 record.

## Processing and operations

Uploads are processed synchronously with an 8 MB default cap and a 50 MP pixel limit. This keeps current work bounded; large video, document, malware-scanning, background derivative, retry orchestration and orphan cleanup jobs are not implemented. Do not add browser CORS for R2 while uploads pass through the application. Set cache headers at the route/domain layer and verify them in staging.

## Limitations and readiness

The source code has not been tested against a live R2 account. The app-proxy public delivery route is a safe interim path, not proof that `assets.techstoriesdaily.com` is configured. GridFS and static public assets have not been inventoried or migrated. See [R2_CONFIGURATION.md](R2_CONFIGURATION.md) and [MEDIA_STORAGE_MIGRATION.md](MEDIA_STORAGE_MIGRATION.md).
