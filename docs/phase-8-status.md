# Phase 8 status — citation, verification and multimedia intelligence

Phase 8 is **in progress**. The newsroom now records source authority, section citations, important claims, supporting and contradictory sources, confidence, and a standard/high risk setting. The publication gate checks source accessibility, missing or duplicate section citations, important-claim verification, unresolved contradictions, and independent corroboration for high-risk stories. Hero images can carry origin, creator, licence, verification notes, generated-art status, caption, credit, and a rights decision. Only an editor or owner can approve hero rights.

These checks are editorial safeguards. A staff-entered confidence score or rights status is not independent verification of a claim or licence.

## Still required for the Phase 8 exit gate

- Citation assistance: evidence-based source suggestions, link health checks near publication, stable section anchors when blocks are reordered, and richer inline/claim citations in the editor.
- Claim verification: evidence passages and timestamps, contradiction resolution notes, an auditable verifier identity, configurable risk thresholds, and source independence rules that account for syndicated reporting and shared ownership.
- Media library and discovery adapters: official newsroom/press kits, licensed archives, government and research media, product screenshots, and YouTube metadata. Each provider requires an explicit terms/licence review and account credentials where applicable.
- Media analysis: dimensions/orientation, duplicate checks, visible-text/logo suggestions, context warnings, and editor-reviewed alt-text suggestions. Analysis must never claim that an image documents an event merely because its content looks relevant.
- Rights-cleared Cloudflare R2 uploads and managed media metadata. Legacy GridFS reads remain available for historical assets. Upload only TSD-owned or rights-cleared assets.
- Section media, document attachments, video embeds with canonical URLs and removed-video fallbacks, conceptual illustration handling, and placement suggestions.
- Editorial Copilot commands for independent confirmation, contradiction search, contextual explanation, claim extraction, and safe headline, media, email, and WhatsApp previews.

**Exit gate remains open:** editors must be able to trace each important claim to reviewed evidence and each used asset to an approved rights/origin record, including section-level media. External provider behaviour and licences must be verified in the actual accounts before enabling those integrations.

## Step 8 — visual acceptance recovery (2026-12-26)

The A5 test worker in `scripts/verify-a5-staging.ts` omitted the fifth
`runVisualGeneration` argument, the queued authorization ID. The production
function returned before acquiring a lease when a pending authorization existed
without a matching supplied ID. The fixture had the same omission in its
subsequent successful-generation worker. Both now forward the ID as the real
worker does. No production authorization rules were changed.

The instrumented failing run received the queue job at
08:13:31.361Z with an authorization ID. At 08:13:51.669Z the visual pack
was still generating, the mocked provider had zero calls, and attempt 2
remained running without a provider-start marker or heartbeat. Attempt 1
was blocked with its deliberately expired lease. The queue had no retained
jobs at observation. This was an early-return fixture defect, not evidence
of a lease-expiration defect. The diagnostic run did not capture database
update counts or a reconciler invocation timestamp for this early return.

Five consecutive `A5_QUEUE_PROBE=1 npm run a5:verify-staging` runs passed
using isolated databases/queues and mocked providers. The assertions cover
interruption before provider start, uncertain provider outcomes, retry
denial until resolution, successful private asset persistence and review.
`npm run check` passed with 119 tests and the production build.
`git diff --check` passed.

The signed-in browser was inspected at 390px, 768px and 1440px. The overview,
mobile menu and review queue, tablet production recovery desk, and story
review layout were visible. The existing review record was published and
had no current editor handoff, so it did not establish the complete owner
decision/revision journey. The A5 probe covers multiple stages but is not
proof of all Step 8 acceptance criteria, including a full revision and
resubmission journey, YouTube placement and the Nairobi daily cap together.
Step 8 remains open pending those acceptance checks and a targeted
interruption trace for persisted-artifact recovery. No live AI requests or
publication were initiated.

## Step 8 — final technical acceptance attempt (2026-12-26)

**Decision: open.** The dedicated revision verifier failed. Returning a
ready-for-review story to editorial review persisted the audit reason and
advanced the story revision, but the linked production remained
`ready_for_owner` with its previous editor sign-off. No automatic feedback
routing, selective regeneration or resubmission was demonstrated. Permanent
rejection and the three feedback categories remain unverified. Run
`npm run revision:verify-staging` to reproduce. The existing manual
story-revision rebind flow is not evidence of automatic resubmission.

The isolated `npm run daily-limit:verify-staging` assertions passed for
concurrent selection of ten, rejection of excess and duplicate selection,
Nairobi midnight, a lower cap, and persisted summary. The test simulated
midnight with a clock and read persisted counters; a separate application
restart and retry/revision reservation test remain outstanding. The cap counts
productions, and paid AI execution remains disabled in the test settings.
The settings page reads the same persisted daily counter through
`getAutomationSummary`.

The reconciler previously trusted the production's output pointer alone.
It now checks the persisted research, draft, visual or citation artifact,
its binding and relevant hashes before marking an execution complete.
The isolated `npm run artifact-recovery:verify-staging` assertions passed
for valid, missing and stale inputs across those four stages. These are
synthetic records, with a no-illustration visual decision. Real asset
verification, duplicate provider call counts and full downstream advancement
are not established by this verifier. Citation remains a human handoff.

The isolated mocked A5 and automation verifiers passed before the final
artifact checks were added. Final rerun results are recorded below.
`npm run check` passed with 119 tests and a production build, and
`git diff --check` passed.

Owner review URLs
- http://localhost:3000/newsroom
- http://localhost:3000/newsroom?view=approvals
- http://localhost:3000/newsroom/story/9663e41b-e47c-44e1-bbfb-fe1ba0469a78/review
- http://localhost:3000/newsroom/production/484874c6-5ba9-4bc8-bc31-f364e43324f2
- http://localhost:3000/newsroom/automation

The story URL is an existing published record, not a revised review fixture.
No persistent owner-review revision fixture was created in the application
database. A working revised-story URL awaits the missing routing behavior.
No live AI requests or publication were initiated.

## Automated revision follow-up

**Decision: open.** Owner return and permanent rejection now update the
linked production in the story transaction. Return clears the old sign-off
and records feedback and categories; rejection cancels the production.
The isolated revision verifier passed synchronization, stale revision denial,
rejection and routing checks. Deterministic routing covers writing, research,
evidence, citation and media. Draft revisions have a scoped worker path that
reuses the story ID and preserves existing media blocks. Research and media
routes currently require attention and lack automatic completion. Citation
preparation remains advisory and human citation and editorial sign-off are
required. Full automatic resubmission has not been demonstrated.

The existing daily-limit verifier passed its concurrent capacity, duplicate,
midnight and lower-limit checks. Restart, retry and revision reservation
checks remain outstanding. The artifact verifier passed synthetic valid,
missing and stale records for research, draft, visual and citation. It does
not yet prove actual provider call counts or the full persisted-asset journey.
The multimedia unit test verifies block order, credits, citations and rejection
of arbitrary video URLs. Browser rendering and unavailable-video behavior
remain to be verified.

The isolated mocked A5 and automation verifiers passed. The full check passed
120 tests and the production build before the final media-preservation helper;
rerun the check for the final tree.

Development fixture commands are `npm run fixtures:review` and
`npm run fixtures:review:cleanup`. They require an explicitly named
`TSD_FIXTURE_DATABASE` matching the connected `tsd_dev` database (or
`tsd_dev_*`) and disabled publication. Creation prints review and production
URLs. These synthetic UI fixtures do not prove workflow completion. No fixtures
were inserted into an unverified application database. Publication of
`tsd-dev-fixture-*` slugs is forbidden.

Remaining core blockers are automated research/media routing, verified
revision resubmission with mocked providers, full artifact recovery call-count
checks and browser inspection of persistent fixtures. Broader intelligence
enhancements are outside this acceptance work. No live provider requests or
publication were performed.

Final rerun after the reconciliation changes: `A5_QUEUE_PROBE=1 npm run
a5:verify-staging` and `npm run automation:verify-staging` both exited 0.
Signed-in browser inspection covered the overview at 390px, automation
capacity at 768px and the approval queue at 1440px. Temporary viewport
overrides were reset. The queue was empty, so a revised owner packet could
not be inspected. Technical acceptance remains open.

## Editorial automation completion — verification checkpoint

**Acceptance remains open.** The revision coordinator now routes eligible
research, media and draft revisions through the existing workflow. Research
revisions retain evidence history; writing revisions reuse the story ID and
preserve media. Approved managed cover alternatives and explicit video removal
have scoped paths. New rights approvals and editorial decisions remain human
gates. Unsupported factual corrections without verified evidence require
attention. No live AI requests or publication were initiated.

### Verification

- `revision:verify-staging` passed return synchronization, stale revision
  denial, sign-off invalidation and permanent rejection. This verifier does
  not yet exercise complete writing, research, combined or media resubmission
  journeys with provider call-count assertions.
- `daily-limit:verify-staging` passed concurrent capacity, duplicate selection,
  persisted capacity from a new connection, Nairobi midnight and lower-limit
  checks. Actual retry, revision, media and reconciliation slot-count checks
  remain outstanding.
- `artifact-recovery:verify-staging` passed synthetic valid, missing and stale
  artifact checks. Actual interrupted mocked worker operations and provider
  call counts remain outstanding.
- `A5_QUEUE_PROBE=1 npm run a5:verify-staging` and
  `npm run automation:verify-staging` passed with isolated staging resources
  and mocked providers.
- `npm run check` passed 120 tests and the production build before the final
  small revision-attention handling change. See final validation below.

### Development review fixtures

Five synthetic records were seeded in the explicitly named `tsd_dev`
database with publication disabled. Start the loopback-only review server with
`npm run fixtures:serve`. It uses port 3218 and its own Next.js build directory.
The protected URLs require a staff account in that development database.
The preview URLs are development-only, read-only synthetic previews.

| Fixture | Story review | Production |
| --- | --- | --- |
| Awaiting review | http://127.0.0.1:3218/newsroom/story/6e6b27e8-6348-4520-a2c7-019458f0b385/review | http://127.0.0.1:3218/newsroom/production/7389cc20-f5b2-43fc-af5a-2fb7a969e733 |
| In revision | http://127.0.0.1:3218/newsroom/story/9f31df44-dca9-49ce-acb1-fe504d8662b0/review | http://127.0.0.1:3218/newsroom/production/84f113af-277c-4f34-b85b-f110318d367b |
| Revised | http://127.0.0.1:3218/newsroom/story/db9001e0-8578-42a5-a186-34d257588950/review | http://127.0.0.1:3218/newsroom/production/16436cf6-2d48-4f8c-87e6-ba0d867a5d0e |
| Media replacement | http://127.0.0.1:3218/newsroom/story/add9470e-8f27-45bc-8d67-15154e1b2f6d/review | http://127.0.0.1:3218/newsroom/production/40769814-45da-475c-9484-799fcbf76cf7 |
| Rejected | http://127.0.0.1:3218/newsroom/story/ea124947-13bc-4a02-a2f7-ab078dcff417/review | http://127.0.0.1:3218/newsroom/production/1a8002d7-4b5a-4c1d-913c-daebc767c7a4 |

The multimedia preview at http://127.0.0.1:3218/fixture-review/6e6b27e8-6348-4520-a2c7-019458f0b385
was inspected in the browser at 390, 768 and 1440 pixels. It contains a
synthetic cover, inline diagram, credit, citation and video fallback link.
The video ID is synthetic. Actual YouTube playback and a validated real
video were not verified. Protected review workspaces were not inspected in
the isolated database because it has no staff account.

### Outstanding acceptance

Complete mocked revision/resubmission and actual worker interruption tests,
including provider call counts, remain necessary. Inline replacement and
newly discovered rights-cleared media still need a complete verified path.
Verify all daily-slot non-consumption cases and the authenticated review
workspace at each viewport. Keep the human editorial, rights and publication
gates in place. No production deployment is authorized.

### Final validation

After the final revision-attention change, `npm run check` passed with
120 tests and a production build. `git diff --check` passed.
The final revision and daily-limit staging verifiers also exited successfully.
Technical acceptance remains open for the specific checks listed above.

## Final core acceptance checkpoint

**Decision: open.** The final brief's full worker-driven revision and
interruption acceptance has not been demonstrated. No live AI requests or
publication were initiated.

- Added guarded development editor provisioning with a hidden terminal password
  prompt, explicit development database selection and disabled publication.
  Run `TSD_FIXTURE_DATABASE=tsd_dev PUBLICATION_LIVE=false npm run fixtures:staff -- --email=editor@example.com`.
  For targeted cleanup append `--cleanup` to the same command. Existing
  unlabelled accounts cannot be changed by this command.
- Start `npm run fixtures:serve`, then sign in at
  http://127.0.0.1:3218/newsroom/sign-in. The sign-in page rendered in the
  browser. Authenticated workspace inspection awaits owner-supplied credentials.
- Inline replacement now supports an explicitly numbered image block in the
  feedback, using an approved managed asset. New discoveries still require
  rights review and managed storage. End-to-end replacement verification remains
  outstanding.
- The multimedia preview now references the public Google for Developers
  video https://www.youtube.com/watch?v=cKxRvEZd3Mw . The video was found in
  search; actual playback and embedding permission have not been confirmed.
  The browser showed the player container and fallback link.
- Revision staging passed its existing synchronization checks. Artifact recovery
  passed synthetic valid/missing/stale checks for four stages. Actual worker
  recovery and provider call counts remain unverified.
- A5 with isolated BullMQ workers and mocked providers passed. Automation staging
  passed. Daily-limit verification intermittently failed with Mongoose buffering
  timeouts during concurrent selection or subsequent transitions. One run
  accepted ten selections before a later transition timed out. The cap's full
  acceptance remains unverified.

The daily verifier's simulated `Date.now()` advanced Mongoose's heartbeat
clock across midnight, making the connection appear disconnected. The verifier
now keeps elapsed time real while simulating calendar dates. The isolated
daily-limit run passed after this correction.

Final `npm run check` passed 120 tests and the production build. 
`git diff --check` passed. The fixture server was stopped after sign-in
inspection. Start it with `npm run fixtures:serve` for owner review.
Full revision journeys, actual interrupted-worker call counts, authenticated
viewport inspection and real embedded playback remain open. Owner acceptance
is pending these checks.
