# Phase 4 — human newsroom CMS and trust system

> **Phase 4 status: OPEN.** This file records earlier newsroom CMS and trust-system work. It does not establish completion of the AI-assisted production workflow in the current Phase 4 brief.

## Implemented in this increment

- Password-based staff identity with scrypt hashes, random opaque 12-hour sessions stored by digest in MongoDB, HTTP-only Strict cookies, sign-in throttling, security events and a hidden-password staff bootstrap CLI. Roles: Super Admin, Editor, Writer, Researcher, Distribution Manager and Analyst. Editorial permissions are enforced in API handlers and write functions.
- Active story queues with counts and filters, a TipTap draft editor, 2.5-second autosave, manual save, expected-revision concurrency control, immutable revision snapshots and audit events. Revision history identifies changed fields and preserves saved body data.
- Story states from draft through editorial review, ready for owner review, owner review, approval, manual scheduling and publication. Only the Super Admin can approve, schedule or publish; a scheduled story still requires a manual owner publication action after its time. Discovered candidates cannot call this path.
- Source records and paragraph/quote/list citations stored with each story; important claim and evidence-source records. The quality gate blocks missing substantive body, inaccessible or weak sources, uncited body blocks, broken references, unsupported important claims and uncleared hero rights.
- A dedicated owner-only correction operation that preserves earlier revisions and adds a visible public notice. Public reads now query only `published`/`updated` records with a publication time and require `PUBLICATION_LIVE=true`.
- A validated submission intake with a honeypot, throttling and newsroom inbox. Editors can mark leads reviewing, accepted or rejected with an audit event. Intake is closed by default with `SUBMISSIONS_OPEN=false` until approved privacy language and operational review.
- Server-side input allowlists; TipTap JSON is converted into React-rendered article blocks without inserting raw HTML. Editorial URLs are restricted to HTTP(S). Admin responses are no-store/noindex with basic security headers.

## Setup and verification gates

1. Configure a **non-production** MongoDB Atlas replica set and provide `MONGODB_URI` through a local untracked environment or secret store. MongoDB transactions are required for story, revision and audit atomicity.
2. Set `MONGODB_URI` in the project's untracked root `.env` file (or the terminal environment), then run in an interactive terminal: `npm run staff:create -- --email=your-address@example.com --name='Emmanuel Kerich' --role=super_admin`. The script loads the root `.env` automatically and asks for a hidden password of at least 12 characters. Additional staff roles can be created by a trusted operator with the same command and an appropriate `--role`. This CLI must be limited to trusted operators with database access.
3. Exercise a real story through create, autosave, citation/claim checks, review, approval, publication and correction in staging. Verify conflict handling and role denial with separate staff accounts. No real content has been inserted by this implementation.
4. Keep `PUBLICATION_LIVE=false` and `SUBMISSIONS_OPEN=false` until the owner approves the first content, legal pages, source and media rights, and production launch.

## Outstanding Phase 4 work

- Atlas-backed end-to-end tests and a staging acceptance run require a confirmed non-production database and staff accounts. They have not been performed.
- Password reset, multi-factor authentication, optional Google sign-in, account administration, session revocation UI, comprehensive access logs and production Nginx rate limiting remain to be built and reviewed.
- The editor currently supports text, headings, emphasis, quotes, lists, citations and claims. Tables, callouts, document/video embeds, Cloudinary uploads, image positioning, SEO/email/WhatsApp previews and advanced source-panel workflows remain open. Media input is in the API contract but needs a reviewed rights-cleared upload flow.
- Sources and evidence links are story-local in this increment. A shared Source Graph, canonical SourceDocument records, provenance history, contradiction review and claim-level citation controls remain open.
- Submission attachments (press releases, media and documents), embargo handling policy, spam review, deletion/retention controls and final privacy text remain open. The form stays closed by default.
- The status gate checks core evidence and rights. Duplicate-event detection, source reachability checks, editorial override policy, SEO/distribution metadata, persona relevance and external legal/security escalation need explicit implementation before the full Phase 4 exit gate.

## Current verification

`npm run check` covers TypeScript, unit tests and a production build. Tests exercise role restrictions, password/session primitives, origin checks, input allowlists and quality gates. It does not prove Atlas transactions or a real login flow without configured infrastructure.

## Phase 4.1 persistent controls and candidate handoff — 2026-12-20

The former checkpoint below described a default-off eligibility helper without persistence or worker handoff. Phase 4.1 has now connected that policy to MongoDB settings, a super-admin controls page, audited optimistic updates, the BullMQ evaluator and a deduplicated evidence-stage production record. See [phase-4.1-status.md](phase-4.1-status.md) for implementation scope and isolated Atlas evidence.

- Settings default off and globally paused. Automatic evidence preparation and paid AI are schema-locked off; human review and exception escalation are required.
- Automatic selection, if deliberately enabled by a super admin, only creates a queued evidence-stage record. It does not fetch evidence or queue an AI task. Existing jobs are preserved during a global pause.
- The full `npm run automation:verify-staging` passed from the owner's environment: temporary-Atlas settings role/CAS/audit checks, one-job idempotency, daily reservation, concurrent capacity limits, global pause, manual-selection compatibility, and an isolated Redis/BullMQ job completion.
- This does not close Phase 4. The generic queue probe is not the production worker or full editorial journey; no provider call or production deployment was verified. No Phase 5 work started.

## Phase 4.2 workflow orchestration and recovery — 2026-12-20

Phase 4.2 implementation has started and remains open. Persistent stage-attempt records, per-production pause, a newsroom recovery view, conservative provider-ambiguity handling and research queue reconciliation were added. The mocked A5 recovery pilot passed with an isolated BullMQ worker and disposable Atlas database. Draft and visual queue reconciliation, leases, complete exception actions, cross-stage invalidation and broader failure tests remain open. See [phase-4.2-status.md](phase-4.2-status.md). No Phase 5 work started.

## AI-assisted workflow checkpoint — 2026-12-20

- Added deterministic candidate prioritization for regional relevance, source authority, freshness and topic coverage. Incoming candidates are ordered by the score and display a high/medium/low triage label. Copy states that this is not fact verification.
- Added pure, tested eligibility rules for future automatic research selection. The policy defaults to disabled; it currently has no persistent settings, admin controls, production-job handoff or worker integration. Candidates still require staff selection.
- Focused prioritization tests passed 5/5. The full `npm run check` passed: formatting, TypeScript, 93 tests, and Next.js production build.
- No end-to-end pilot, live R2 object integration, persisted cost budget, or automatic candidate-to-owner packet journey is claimed. No Phase 5 work started.
- Detailed workflow and limitations: `docs/EDITORIAL_WORKFLOW.md`. The required AI architecture, source registry, editorial standards, evidence, operations and cost documents have initial factual checkpoints; they do not imply the workflow is complete.
