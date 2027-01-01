# Newsroom operations and recovery

## Service map

- Web application: Next.js routes and authenticated newsroom workspaces.
- Persistent state: MongoDB source/candidate, staff/story/revision/audit, and production-stage records.
- Background work: Redis + BullMQ source-fetch, candidate-cluster, candidate-embed, production-research, production-visual and production-draft queues.
- Media: Cloudflare R2 configuration and media metadata are implemented; live object credentials and object-level storage verification remain outstanding in Phase 3.1.

## Current worker behavior

The worker starts queue consumers with bounded concurrency. It schedules due sources and unclustered candidates on a five-minute timer, with three-attempt exponential retry settings for collection/clustering jobs. When all persisted automation switches are explicitly enabled and global pause is clear, it also schedules the candidate evaluator every five minutes. The evaluator rechecks settings and candidate/source state and creates only a deduplicated queued evidence-stage record; it does not queue evidence preparation or AI. Production research, visual and draft queues still require explicit authenticated staff actions after their workflow gates. Jobs are idempotency keyed in their respective workflow paths and artifacts are revision/source bound. A later stage failure should resume from its own stage and reuse successful saved outputs.

## Safe operating sequence

1. Confirm MongoDB, Redis and worker health before triggering collection or AI work.
2. Activate only reviewed source records and inspect fetch history.
3. Review incoming candidate source/date/priority. Keep automatic selection off unless the super admin has reviewed limits and intends to create evidence workspaces automatically; manual selection remains available.
4. Complete and sign off the evidence pack before queuing research.
5. Review research limitations and claims; approve media rights or record a no-cover decision.
6. Generate a draft only from the bound evidence/research; run citation checks and resolve blockers.
7. Complete editor sign-off on the exact draft revision before owner review.
8. The owner makes the final return/hold/reject/approve/schedule/publish decision.

## Recovery and visibility gaps

Collector operations expose queue health and failed-job retries. Production records stage state, failure and retry data. Phase 4.1 adds a persisted global pause and candidate-handoff limits. The pause blocks new handoffs and all new OpenAI gateway calls, including research, draft, visual, classification and embedding tasks. A super admin can grant one audited exception to a manually selected production job for evidence and research only; it expires after 30 minutes and does not change the global pause. A provider request already in progress may finish; completed output is preserved. Queued research/draft records remain recoverable, while a visual task caught by the pause is marked retryable without a provider call. The pause does not cancel active source fetches. A unified operations view, automatic stage orchestration, dynamic concurrency, cancellation UX and alerting remain incomplete. Before manual retry, check whether the stage already saved an artifact to avoid repeating a paid AI call. Do not clear/obliterate production queues as a normal recovery action.

## Super-admin password recovery

Run `npm run staff:reset-owner-password` from an interactive terminal with the intended `MONGODB_URI` configured locally. The command locates the existing super-admin without requiring the account email, reads the new password twice without echoing it, enforces the normal 12-character minimum through the password hasher, updates the password hash, and revokes that account's active sessions. It does not create another account or change the account email. Never pass the password as a command-line argument or paste it into chat. The command was not run as part of implementation.

## Data and security

Protect MongoDB/Redis and R2 credentials; never place secrets in source, story body or operational notes. Private evidence and unapproved assets must not be delivered by public routes. Review role checks and audit records for all state mutations. Provider outages must leave the production job recoverable and must not make an AI or worker actor appear to be the owner.
