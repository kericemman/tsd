# Tech Stories Daily — project status handoff

**Prepared:** 20 December 2026  
**Project:** Tech Stories Daily (TSD)  
**Repository:** `/Users/user/Desktop/tdag-news`  
**Purpose:** Current factual status for continuation in ChatGPT. This handoff separates verified implementation from remaining work and does not authorize Phase 5.

## Executive summary

TSD is a rebranded technology news and intelligence publication focused first on Kenya, then Africa, with global technology coverage when it has meaningful regional relevance. The project has a substantial Next.js/TypeScript application: public publication pages, newsroom authentication and editorial controls, source collection, candidate clustering, evidence-bound research and drafting modules, citation review, media metadata and R2 configuration, subscriber/premium foundations, and human-only publication authority.

The current work is Phase 4: connect the existing pieces into a reliable AI-assisted newsroom where approved sources produce useful candidates, AI prepares evidence-backed research and original drafts, editors resolve issues, and the owner receives a complete review packet. **Phase 4 is not complete.** The latest implementation added transparent candidate prioritization and baseline documentation. Automatic selection is still off and not connected to persisted controls or production-job creation. There is no verified end-to-end pilot for the full pipeline in this checkpoint.

## What was verified in the latest code checkpoint

- `npm run check` passed: Prettier, TypeScript, 93 tests and a Next.js 16.3.8 production build.
- `git diff --check` passed.
- Candidate priority is computed from geography, source authority, freshness and topic coverage; the incoming queue displays its relative label and explains that this is not fact verification.
- Automatic research eligibility has unit tests and defaults to disabled. Future-dated/unknown timestamps receive no freshness points.
- Existing modules and controls were reviewed. Source monitoring and clustering have BullMQ workers; evidence, research, media, draft and citation workflows exist as versioned production stages; AI cannot approve or publish.

These are code/build/unit-test results. They do not prove a live MongoDB/Redis session, current provider health, or full workflow execution.

## How the intended workflow compares with the current system

| Intended capability | Current status |
| --- | --- |
| Monitor approved sources | RSS/Atom/manual source records and a BullMQ collection worker exist. The worker schedules due feeds every five minutes. Other source types are not generally integrated. |
| Turn developments into useful candidate queue | Feed entries become structured candidates with source/date/region/topic metadata. The new transparent score orders the human triage queue. It is a fixed-weight heuristic, not AI truth or newsworthiness verification. |
| Consolidate duplicates | Canonical URL dedupe and conservative title/date clustering exist. Full event/source lineage, syndication detection and independent corroboration modelling remain incomplete. |
| Automatically select candidates for production | **Not connected.** A default-off pure helper exists; no persistent admin setting, worker handoff or automation control center uses it. Staff selection is still required. |
| Research grounded in evidence | Production evidence packs and research agents exist. Research is queued after evidence-stage sign-off and is advisory. A fresh full pilot was not performed in this checkpoint. |
| Generate an original article | A draft agent consumes reviewed evidence/research and maps paragraphs to evidence. It is not yet verified as part of a complete automated journey from new source to owner packet. |
| Discover and store media | Official-page media discovery and rights-gated selection exist. Live R2 upload/read/private-denial/public-promotion integration is not verified because a usable dev credential is unavailable/unconfirmed. |
| Fact/citation/editorial checks | Revision-bound citation audit and editor quality gates exist. They identify structural/support issues but cannot independently establish semantic truth. A unified actionable editorial quality agent is incomplete. |
| Deliver complete owner review packet | Owner review and revision-bound decisions exist. The full populated packet, including complete media, evidence, research, warnings and editor sign-off, has not passed an end-to-end pilot in this checkpoint. |
| Control provider spend and operations | AI gateway limits input and daily call count and records usage when available. This is not a monetary budget. Persistent cost limits, per-task model routing, global pause/resume and production operations controls remain incomplete. |

## Infrastructure and external dependencies

- MongoDB Atlas and Redis/BullMQ are project dependencies. This checkpoint did not run a fresh live health probe against either service.
- Cloudflare R2 production/development buckets and public media hostnames were previously configured and DNS/TLS probes passed. The current status of the earlier development R2 token is unverified, the owner said it was not visible, and the local R2 key fields were blank in the last recorded inspection. No object-level integration test has passed. See `docs/phase-3.1-status.md`.
- No new live OpenAI, Resend, WhatChimp, Paystack or R2 calls were made for this Phase 4 checkpoint. Paystack and WhatChimp remain outside this phase's activation scope.
- Public production launch, external domain routing and a full release acceptance are not established by the local production build.

## Security and editorial boundaries

- Source content is treated as untrusted input; structured AI output is schema validated and referenced IDs are checked against saved evidence.
- AI output remains advisory; a human editor reviews the article and the owner retains approval/publication authority.
- Rights-pending/unapproved media must remain private and cannot be represented as cleared documentary media.
- Automatic publishing is disabled. No Phase 5 work has started.

## Immediate next Phase 4 work

1. Implement persistent newsroom automation settings with role checks, safe defaults and audit history (pause/resume, thresholds, limits and concurrency).
2. Add a duplicate-safe candidate-to-production handoff that does not start paid research until required evidence and policy gates pass.
3. Connect/reconcile stage orchestration so saved outputs survive retries without repeated AI charges; expose failures and recovery in the newsroom.
4. Inspect/confirm R2 token scope and test the authenticated Next.js upload plus MongoDB media-record lifecycle before treating app media integration as complete.
5. Add monetary spend controls and per-task model routing before enabling any automatic paid generation.
6. Run a controlled, non-publishing pilot for Kenya, Africa and globally relevant technology; record evidence from source collection through owner review packet.
7. Re-run format, lint (if defined), typecheck, unit/integration tests, build, authorization checks, media privacy checks and staging acceptance; only then assess Phase 4 exit criteria.

## Source documents

- `docs/phase-4-status.md` — historical newsroom implementation plus latest Phase 4 checkpoint.
- `docs/VERIFICATION_REPORT.md` — dated test and infrastructure evidence.
- `docs/EDITORIAL_WORKFLOW.md` — actual flow and boundaries.
- `docs/AI_AGENT_ARCHITECTURE.md`, `docs/SOURCE_REGISTRY.md`, `docs/EDITORIAL_STANDARDS.md`, `docs/EVIDENCE_AND_VERIFICATION.md`, `docs/NEWSROOM_OPERATIONS.md`, `docs/AI_COST_MANAGEMENT.md` — detailed component status and gaps.
- `docs/intended-workflow-backlog.md` — broader project delivery ledger.

**Current phase decision:** Continue Phase 4. Do not mark Phase 4 complete and do not proceed to Phase 5 yet.
