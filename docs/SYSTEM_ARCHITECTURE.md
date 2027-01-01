# System architecture (observed in repository)

## Runtime shape

```text
Readers / newsroom staff
          │
          ▼
 Next.js 16 App Router ───── MongoDB Atlas (application records)
          │                         │
          ├── server routes/actions  ├── newsroom/articles/audit/production records
          │                         ├── collector/research/media/Premium records
          │                         └── Vector Search (candidate embeddings; account index unverified)
          │
          └── BullMQ queues ◄──── Redis ◄──── separate `src/worker/index.ts`
                    │
                    ├── source fetch and clustering
                    ├── embeddings, research, visuals and draft jobs
                    └── periodic expiry/payment reconciliation

External providers are called server-side through modules; not every interface is wired or account-tested.
```

## Code boundaries

- `src/app`: public routes, protected newsroom pages, route handlers and metadata/feeds.
- `src/components`: public/editorial UI, newsroom shell, TipTap editor, review workspaces and workflow controls.
- `src/modules/newsroom`: staff sessions/RBAC, story persistence, revision/audit, quality and review links.
- `src/modules/collector`: source registry, RSS/Atom fetch, candidates, clusters, entities and opportunities.
- `src/modules/production`: evidence, research, media, visual, draft, citation and editorial workflow records/guards.
- `src/modules/ai`: OpenAI gateway, classification, embeddings/vector search and queues.
- `src/modules/email`, `src/modules/premium`, `src/modules/providers`: Resend, subscription/payment policy and provider contracts.
- `src/lib`: environment validation and MongoDB/Redis connection clients.
- `src/worker/index.ts`: source, cluster, embedding, research, image, draft and recurring work processors.
- `scripts`: staff setup and disposable/validation probes.

## Data architecture

The project uses MongoDB collections through Mongoose connection and native collection APIs. Domain contracts are primarily Zod schemas rather than a centralized migration framework. Indexes are created lazily by module code. Workflow and story data are spread across collections for articles/revisions/audit, staff/session/security, sources/candidates/clusters/entities/opportunities, production jobs/events, evidence/research/media/visual/draft packs, citation audits, AI runs/vectors, email records and Premium/payment records. See source modules for exact names and indexes; no complete ER diagram or migration registry exists yet.

MongoDB transactions are used in selected state changes, so staging/production MongoDB must support replica-set transaction semantics. Vector search requires a compatible Atlas deployment and an explicitly created index.

## Queue architecture

`REDIS_URL` is required to initialize ioredis/BullMQ. The worker runs separately from the web app. It schedules source fetch, clustering and recurring expiry/reconciliation; other routes enqueue research, visual and draft work. Retries, stage hashes and idempotency are present in specific flows, not a global orchestration system. Worker readiness, queue retention, observability, deployment and restart behavior remain operational acceptance items.

## Media architecture

- Public/static brand and premium illustrations are under `public/`.
- New generated conceptual visuals and newsroom uploads use server-side Cloudflare R2 service functions; MongoDB stores media metadata and rights records. Existing generated visuals remain readable from GridFS through a legacy fallback.
- Newsroom previews use authenticated server proxy routes. Public article media is delivered by `/api/media/{id}` only when an approved, processed asset is referenced by a published story. Dedicated public-bucket delivery via the configured asset domain is prepared but not activated.
- No active Cloudinary integration was found in the repository. R2 code is implemented, but live credentials, buckets, policies, and domain delivery have not been operationally verified.

## Infrastructure boundary

The repository targets Hostinger VPS, Nginx and PM2 in docs/config, with separate web and worker processes and Atlas/Redis managed services. Deployment files exist, but no deployment readiness, current VPS configuration, DNS cutover, TLS, network allowlist or production health evidence was available in this audit.

## Brand and domain boundary

`src/modules/domain/brand.ts` owns static TSD identity, logos, palette, byline, locale and canonical-domain fallback. `PUBLIC_SITE_URL` sets public canonical/SEO/feed URLs; `APP_URL` sets absolute application callbacks and review/notification links. Both are validated as HTTPS outside loopback. The public site and newsroom currently share the same app origin and path-based boundary. The future `media.techstoriesdaily.com` product is not part of this runtime. Cloudflare DNS/TLS, private edge allowlisting, Resend sender verification and R2 are not verified or changed.
