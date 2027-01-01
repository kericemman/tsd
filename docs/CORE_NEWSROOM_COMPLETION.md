# Core newsroom completion sprint

## Acceptance checklist

- [x] Inspect existing implementation and preserve workflow history.
- [x] Review the reference story's persisted stage and artifacts.
- [x] Verify R2 development private and public object access with disposable probes.
- [x] Review structured research contract and existing validation diagnostics.
- [x] Add research context and private cover preview to the owner packet.
- [ ] Resolve reference story evidence blockers through human source review.
- [ ] Complete citation handoff and human editor sign-off.
- [ ] Obtain owner acceptance of the completed packet.
- [ ] Complete current isolated Redis and Atlas workflow verification.
- [ ] Complete remaining database invalidation and worker interruption coverage.
- [ ] Complete signed-in desktop and mobile acceptance.
- [ ] Verify deployment, backup and operational readiness.

## Reference story

The production record [484874c6](http://localhost:3000/newsroom/production/484874c6-5ba9-4bc8-bc31-f364e43324f2) contains the manually selected lead for “Kenya strengthens youth cybersecurity skills through national simulation.”

| Stage | Observed result |
| --- | --- |
| Selection and evidence | Selected; evidence ready and preserved |
| Research | Saved successfully after four historical failures; provider response recorded |
| Editorial angle | Present in research pack |
| Media discovery | Ready; cover decision recorded |
| Visual | Private conceptual illustration generated and reviewed |
| Draft | Saved, bound to story 9663e41b-e47c-44e1-bbfb-fe1ba0469a78 |
| Citations | Revision 7 audit has two blocking findings |
| Editor review | Blocked pending correction and review |
| Owner packet | Preview route exists; current revision lacks editor sign-off |
| Publication | Story remains unpublished |

The audit reports contradictory evidence on the participation claim and an unsupported important claim containing only “Checked”. Inspect the actual source passage and correct the claim records in the story editor. Rerun the citation audit, synchronize the revised story to production, complete citation review and obtain editor sign-off. The [owner packet](http://localhost:3000/newsroom/story/9663e41b-e47c-44e1-bbfb-fe1ba0469a78/review) is available for inspection and is not yet accepted.

## Verification evidence

- `npm run check` passed formatting, TypeScript, 119 unit tests and the production build before the owner packet addition. TypeScript passed again after that change.
- `git diff --check` passed at the initial checkpoint.
- `npm run media:r2:verify-dev` passed via the authorized network path. Private put/head/read, public development delivery with cache headers, private public-domain denial (404), and cleanup passed. The restricted network attempt failed at private put. This probe does not establish editorial promotion or editor integration acceptance.
- `npm run automation:verify-staging` passed database policy and concurrency assertions, then failed at isolated Redis connection with ECONNREFUSED.
- `A5_QUEUE_PROBE=1 npm run a5:verify-staging` failed at Redis connection. Earlier restricted execution also failed Atlas DNS. Historical passing runs remain documented in the Phase 4.2 status.
- Browser inspection confirmed the current citation blockers and saved stage history. Signed-in responsive acceptance remains open.
- Research uses strict structured output with source validation and safe diagnostics. The successful recorded response proves this story produced a pack. Historical invalid output remains recorded.

## Defects and changes

The owner packet now includes the research angle, regional assessment, source extracts, open questions and private illustration preview. Newsroom navigation and error boundaries were updated in the preceding cleanup. No editorial claim was marked verified on the owner's behalf.

## Prioritized launch plan

1. Resolve source claims, review citations and obtain editor and owner acceptance.
2. Restore access to the intended local Redis service and rerun isolated acceptance checks. Finish Phase 4.2 recovery, invalidation and responsive acceptance.
3. Verify R2 editorial promotion and editor media integration with disposable development assets. Retain private access until rights approval.
4. Prepare the VPS web and worker processes, Nginx, TLS and domain configuration. Verify staff network access, sessions, database and Redis isolation.
5. Perform backup and restore drills, configure monitoring and error reporting, review dependency vulnerabilities, and validate public SEO and email sender readiness.
6. Obtain separate launch authorization and run production smoke checks after deployment.

## Owner decisions

The owner or editor must review source evidence and sign off the current revision. Production deployment and publication require separate authorization. Paystack and WhatChimp remain disabled.

## Newsroom redesign — steps 1 and 2

The workspace navigation now prioritizes Overview, Review queue, Published stories, Story discovery and Media library. Production and editing remain available under Editorial. Operational tools remain in the secondary menu.

The overview removes the repeated workflow navigation and gives the recommended action a descriptive button. The review queue and stories in preparation remain visible.

The authorized editorial review path supports the global pause for human sign-off with a current, clear citation audit and a story marked ready for review. The preparation action refreshes the audit and binds the current revision. Global automation remains paused.

Signed-in visual acceptance and a complete live sign-off journey remain unverified.

## Step 3 — Editorial writing

The drafting agent uses the versioned TSD voice profile in
`src/modules/production/editorial-voice.ts`. It asks for direct language,
source supported explanations, appropriate attribution and relevant regional
context. Research remains a separate input. The existing draft contract maps
sections to supported facts and keeps human review in place.

The owner can manage additional guidelines and style examples at
`/newsroom/editorial-voice`. Changes are versioned in MongoDB and audited.
New drafts and requested revisions use the active profile alongside the
mandatory base standards. Examples guide style only. Type checking and
targeted profile and draft-contract tests passed. Signed-in persistence and
live article quality still require owner acceptance.

## Automatic draft handoff

After media and visual review are complete, the visual completion action can
queue the existing Draft Agent when TSD_AUTOMATIC_DRAFT_ENABLED=true,
automation is enabled and the global pause is off. The queue uses the existing
per-story authorization, job identity, worker lease and gateway call budget.
The flag defaults to false. Media rights and visual decisions still require
review. This change does not enable paid automation or initiate a provider call.

Research completion still enters media discovery. Fully unattended media
selection and visual generation remain outstanding, as does monetary budget
reservation and reconciliation. The call budget is a request count.

The worker now also reconciles eligible queued drafts every five minutes
when automatic drafting is enabled. It skips existing draft authorizations
and provider attempts and uses the original authorized staff selector.
Automatic selections without a staff selector require a separate service
authorization path. Global pause and the opt-in flag remain enforced.

Step 4 follow-up routes automatically selected jobs through the active
super-admin who last configured automation. Draft scheduling now also
requires paid execution opt-in and a nonzero budget. Existing execution
leases and single-use authorizations remain in force. Targeted policy and
draft-contract tests and type checking passed. The live worker handoff
requires runtime verification.

## Step 5 — Media integration

Story quality now requires an approved cover before review. Existing managed
inline images retain their captions and credits. The editor accepts validated
YouTube IDs and supported HTTPS URLs, with a title and attribution. Public
articles render responsive, lazy loaded privacy enhanced embeds and a fallback
link. Arbitrary iframe markup is not accepted.

Source discovery now also checks image elements within article markup,
deduplicates candidates and retains their discovery method. Candidates remain
pending rights review. Public IPv4 filtering was corrected in the collector
and reused by media discovery. Targeted media tests and type checking passed.

Automatic placement of cleared inline assets, video discovery, and automatic
cover import remain outstanding. Existing video embeds require validated
IDs and attribution. Source pages may lack article markup or be unreachable.
Live media import and responsive embed acceptance remain unverified.

## Step 6 — Owner decisions

The owner review panel prioritizes Approve and publish, Return for revision,
and Reject story. Revision and rejection collect a reason. The publish action
runs the existing authorized transitions in sequence and stops on a failed
validation. Publication remains subject to the environment's live flag and
quality checks. Hold and scheduling remain available in the relevant states.

Revision instructions are recorded in the story transition audit. Automatic
routing to individual agents and regeneration of affected artifacts remain
outstanding. The sequential publication action has not been exercised against
a live story.

## Step 7 — Selection and spending controls

Automatic selection settings now cap the target at 10 stories per Nairobi day.
Existing transactional selection reservations enforce the configured target.

The AI gateway reserves a configured monetary ceiling per provider request
in a shared MongoDB ledger, resetting at Nairobi midnight. The daily budget
defaults to zero, which blocks live provider requests until configured.
The separate request count limit remains active.

Set AI_DAILY_BUDGET_USD_CENTS and AI_MAX_REQUEST_COST_USD_CENTS using a
conservative ceiling based on the selected models and request limits.
Reservations are retained at the ceiling. Actual provider pricing and usage
reconciliation remain outstanding, so this is a reservation limit rather than
a verified cap on the provider invoice. No paid requests were initiated.

## Step 8 — Acceptance verification

The unit suite passed 119/119 after updating the publication quality fixture
to include an approved cover. The A5 isolated queue probe could not connect
to Redis at 127.0.0.1:6379 (ECONNREFUSED). The non-queue probe also reached
Redis-dependent operations and was interrupted after repeated refusals.
An interrupted probe may leave its uniquely named temporary database behind.

Full queue acceptance, the seven representative scenarios and signed-in
desktop/mobile visual acceptance remain open. No live AI requests or
publication were initiated.
