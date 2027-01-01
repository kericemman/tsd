# Media storage: Cloudflare R2 implementation and migration status

## Current state

- Static logo/premium images live under `public/` and are delivered by the application.
- New generated illustrations are written to the configured private R2 bucket and retain their visual workflow metadata. Existing GridFS illustrations remain readable through the legacy fallback in `src/modules/production/visual-store.ts`.
- Story media records track fields such as origin, creator, licence, credit, verification and rights state. `src/modules/production/media-store.ts` discovers official-page image metadata; it is not a general upload pipeline.
- The repository audit found no Cloudinary SDK, upload call, or configured Cloudinary asset references. Cloudinary migration is therefore an inventory finding with no known integration to migrate; no database or provider account was queried.
- R2 implementation is present in `src/modules/media/`: server-side S3-compatible client, configuration validation, private object upload/read/head, signed private URL helpers, copy/delete helpers, Mongo metadata, authenticated newsroom upload/preview routes, and publication-gated public application delivery. Production/dev buckets and both R2 custom domains exist; DNS/TLS probes pass. Live object operations have not run because local dev S3 credentials are blank and current status of a previously observed dev key is unverified. See `docs/phase-3.1-status.md`.
- Public media is currently read from the private bucket through `/api/media/{id}` after verifying an approved managed asset is referenced by a published article. The dedicated `R2_PUBLIC_BUCKET` copy path and `R2_PUBLIC_BASE_URL` resolver are prepared; delivery domains are active, but public bucket copying and object-level integration have not been exercised.
- New editor uploads accept JPEG, PNG, or WebP inputs, decode and orient them with Sharp, and store private originals plus optimized WebP. AVIF is not accepted by the server.

## Target architecture

Keep metadata and editorial decisions in MongoDB; store binary objects in an object-storage abstraction backed by R2. Persist object key, bucket/environment, content type, byte size, checksum, dimensions, created time, visibility, provenance, attribution, licence, rights-review state, generated status and owning story/job/revision. Never trust a client-supplied public URL or rights state.

Suggested object-key shape: `environment/media-kind/YYYY/MM/<random-id>/<sanitized-variant>.<ext>`. Avoid titles, email addresses, phone numbers, tokens and other sensitive/user-controlled identifiers in keys. Use separate dev/staging/production buckets or hard prefixes with IAM credentials scoped per environment.

## Migration steps (non-destructive)

1. Keep the shared R2 service in `src/modules/media/r2-storage.ts`; storage operations are server-only.
2. Decide public-vs-private policy: approved public media can use a custom delivery domain/cache; pending-review/generated previews must remain private and authorization-gated. Use short-lived signed URLs for temporary access; never expose R2 secret keys in the browser.
3. Add server-side MIME allowlist, size and pixel limits, image decoding/validation, malware/content checks as appropriate, random key generation, authorization, upload timeouts, checksum and orphan cleanup records.
4. Create R2 bucket, narrowly scoped access key, CORS only for the exact uploader origins if browser-direct upload is chosen, lifecycle rules, cache and custom domain. Keep bucket private by default until delivery design is approved.
5. Unit tests cover configuration boundaries and public-access policy. Full fake-storage and provider-failure integration coverage remains outstanding.
6. New generated visual writes and newsroom editor uploads use the R2 service. Existing GridFS generated visuals remain readable.
7. Inventory GridFS/public assets read-only. Copy to R2 while preserving metadata, verify count/checksum/content/rights, and retain source until owner-approved cutover and rollback window pass.
8. Update references atomically or through dual-read compatibility. Only remove old GridFS bytes after explicit retention approval and verified backup.

## Acceptance gates

R2 is operational only after test upload/read/delete and private/public access controls pass in staging, audit metadata round-trips, signed URL expiry is proven, cache headers are inspected, and a rollback/restore test succeeds. No media objects were migrated or changed in Phase 3.1. Configuration unit tests passed 6/6. Upload/read/delete, signed URL expiry, and public/private object access checks remain blocked by dev credential cleanup and replacement.
