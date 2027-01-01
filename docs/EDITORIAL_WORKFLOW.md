# Editorial workflow and integrity controls

## Intended path and current evidence

| Stage                        | Implementation location                                                         | Observed status / important gap                                                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Source monitoring         | `src/modules/collector/{store,fetch}.ts`, worker source queue                   | RSS/Atom fetch and source state exist; broader adapters and current operational source availability unverified.                                                                                                                         |
| 2. Lead selection            | `src/app/newsroom/(protected)/incoming`, collector APIs                         | Candidate inbox and explicit staff selection exist; no automatic publication.                                                                                                                                                           |
| 3. Duplicate grouping        | `src/modules/collector/clusters.ts`                                             | Conservative title/date clustering; not a full event graph; editor merge/split not evidenced.                                                                                                                                           |
| 4. Evidence pack             | `src/modules/production/{evidence,evidence-store,evidence-review}.ts`           | Source extracts, claims, passages, timeline and source relationships exist; saved records require live review for present-day operation.                                                                                                |
| 5. Research                  | `src/modules/production/research-agent.ts`, `src/modules/ai/gateway.ts`         | Queued structured advisory research and provenance checks exist; live provider access is not currently verified.                                                                                                                        |
| 6. Claim/citation review     | `src/modules/newsroom/{quality,citation-audit}.ts`, production citation handoff | Revision-bound advisory audit and hard quality gates exist. Algorithmic checks do not prove truth; source passages still need human review.                                                                                             |
| 7. Media discovery/rights    | `src/modules/production/{media,media-store}.ts`, newsroom hero controls         | Official-page image discovery and rights decisions exist in code; broader licensed sources, uploads and current rights decision remain unverified.                                                                                      |
| 8. Explanatory visuals       | `src/modules/production/{visual,visual-store}.ts`                               | Optional generated conceptual illustration with provenance/review is implemented; GridFS is current storage; live creation and storage migration unverified.                                                                            |
| 9. Original draft            | `src/modules/production/{draft-agent,draft-contract}.ts`, TipTap editor         | Source-bound draft generation and review fields exist; end-to-end generation and editorial quality remain to be verified.                                                                                                               |
| 10. Editorial exception desk | `src/modules/production/editorial-exceptions.ts`, `editorial-handoff.ts`, UI    | Exceptions grouped; each remaining warning now requires a disposition and note saved to the revision-bound production stage output. Blocking issues remain hard-gated. Live editorial journey and blocker-resolution audit remain open. |
| 11. Owner packet             | owner review page and `owner-review-actions.tsx`                                | Revision summary, editor handoff, evidence, rights and actions are present in code. Live mobile review and complete distribution preview remain open.                                                                                   |
| 12. Owner notification       | `review-links.ts`, review-link route                                            | Signed one-time link can be generated/copied; WhatsApp sending is not implemented/verified. Link requires authenticated super-admin session and approved private-access network.                                                        |
| 13. Approval/publication     | newsroom story transition APIs and `src/modules/editorial/workflow.ts`          | Human role/state gates and local publication pilot are documented. Current flags, deployment and staging owner journey must be rechecked before launch.                                                                                 |
| 14. Corrections/updates      | story correction route/store and public article view                            | Correction and revision paths exist in code; real correction journey and public verification not currently verified.                                                                                                                    |

## Guardrails found

- Production stage transitions are versioned and record events; source fingerprints and story revision bindings are checked.
- Staff mutations call same-origin checks and authenticated sessions; owner-only actions are guarded server-side.
- Story quality checks block unsupported/missing citations, inaccessible or weak sources, unresolved high-risk claims and uncleared media according to current rules.
- Owner review links are signed, expire, bind to story revision and require an authenticated `super_admin`; the token alone is not a publishing credential.
- Publication requires an owner path and `PUBLICATION_LIVE=true`; payment and Premium signup/checkout default off.
- Generated images have conceptual labeling/provenance controls, but production proof is missing.

## Review risks / gaps

A successful schema, button or isolated test does not prove the entire lead-to-publication path. The current validation production job documented in the old ledger stopped at media discovery, and a separate manual local publication pilot was not the agent-led workflow. The latest live Atlas connectivity was not established; the DNS probe inside the restricted environment was refused. Do not claim a current end-to-end path without a new disposable staging run. Human interpretation remains necessary for semantic accuracy, source independence, legal/reputational risk and licensing.

# Tech Stories Daily — Editorial Workflow

## Operating rule

Tech Stories Daily publishes original, evidence-backed technology journalism. AI performs research and production assistance; staff review editorial decisions and the owner retains approval and publication authority. Public institutional byline: **Tech Stories Daily Team**. AI must not invent authors, evidence, quotations or local relevance.

## Existing flow

1. Authorized staff approve RSS/Atom/manual sources in the source registry.
2. The BullMQ source worker fetches due feeds using conditional HTTP headers, stores source metadata and inserts new canonical-URL candidates.
3. Candidate clustering attempts deterministic same-URL and title/date grouping. Candidate embeddings are an optional separate operation.
4. Staff triage candidates in the incoming queue. The queue now sorts by an explainable deterministic score for geography, source authority, freshness and topic coverage. It is a relevance triage aid, not a truth or publishability check.
5. Staff select a candidate into a persistent production job. The production workspace has separate evidence, research, media, draft, citation and editorial stages, with versioned artifacts and audit events.
6. Research runs only after the evidence stage is signed off. AI research output is advisory and carries links to saved evidence.
7. Media discovery records official-page image leads, but a human must establish permission and credit before selection. Unapproved assets remain private.
8. Drafting consumes saved research and evidence. The current citation audit flags structural and source reachability issues; it does not prove semantic truth.
9. Authorized editor review and a revision-bound owner packet precede any human approval. AI and workers cannot approve or publish.

## Current automation boundary

The source-fetch and clustering workers run on BullMQ; source scheduling is currently a five-minute worker timer. Candidate priority remains an advisory display/order signal. Phase 4.1 adds a super-admin-only, MongoDB-persisted automation control page and a five-minute candidate evaluator. It remains disabled and globally paused by default. If a super admin turns on candidate selection and production-job creation, an eligible candidate can create one deduplicated, queued evidence-stage record. This handoff does not prepare evidence or call AI. The existing evidence sign-off remains a human action before research can run. See `phase-4.1-status.md` for exact gates and verification limits.

The existing structured AI gateway records task, model, prompt version, token usage when provided, duration and outcome. It enforces an environment-configured daily call count and input size, but this is not a monetary budget and not a live configurable newsroom policy. Automated visual generation is separately gated by a staff action and still needs private R2 integration verification.

When global automation pause is active, a super admin may grant one audited, 30-minute exception to one manually selected job at its evidence stage. The exception permits evidence and research stages for that job only; it does not clear the global pause or permit automatic candidate selection, publication, or owner decisions. The exception has a reason, actor, expiry and persistent grant/revoke history. It is available from the production job controls and can be revoked early.

## Human decisions and safeguards

- A source begins proposed and requires an authorized editor/owner to activate it.
- Candidate status and priority do not establish accuracy.
- Research/draft/model output remains unverified until editor review.
- Rights basis, credit and approval must be recorded for a cover asset.
- Story actions are revision-aware and role checked; owner approval is not delegated to AI.
- Public output remains governed by publication configuration and explicit human action.

## Known gaps to close in Phase 4

- Workflow-level monetary AI spend budgets and per-task model routing. Phase 4.1's paid-AI and automatic-evidence switches are fixed off; they are not a spend budget.
- Redis/BullMQ runtime acceptance for the periodic evaluator, plus operational queue health, recovery and alerting. Code now schedules the evaluator, but the isolated staging run verified the MongoDB handoff rather than Redis runtime.
- Broader duplicate-event and published-related-story matching. Current published coverage exclusion is exact canonical source URL matching.
- Automatic planning, media decision routing, drafting, fact/citation checks and actionable editorial quality findings.
- A shared evidence/source provenance graph and independent-source/circular-reporting distinction.
- R2 private upload, approved public promotion, rights metadata and object-level integration tests.
- Operational visibility for all production queues, retries, failures, per-task spend estimates and recovery.
- A small owner-approved Kenya/Africa/global pilot through the owner packet; no automatic publication.

## Relevant modules

- `src/modules/collector`: source registry, RSS/Atom intake and candidate records.
- `src/modules/collector/clusters.ts`: deterministic candidate clustering.
- `src/modules/collector/prioritization.ts`: transparent relevance score and an unused, default-off eligibility policy helper.
- `src/modules/ai/gateway.ts`: structured OpenAI tasks, input/call limits and run records.
- `src/modules/production`: versioned evidence, research, media, draft and editorial production artifacts.
- `src/worker/index.ts`: BullMQ workers and periodic source/cluster scheduling.
