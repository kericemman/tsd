# Phase 4.1 — persistent automation controls and candidate handoff

**Status: Phase 4.1 implementation and isolated MongoDB/Redis staging verification passed. Phase 4 remains open.** This is a limited control and handoff increment. It does not activate unattended operation by default, prepare evidence automatically, call paid AI, approve stories, or publish stories. Do not proceed to Phase 5 based on this checkpoint.

## Delivered

- MongoDB-persisted global automation settings with safe defaults: master off, globally paused, automatic candidate selection off, automatic production-job creation off, automatic evidence preparation fixed off, automatic paid AI fixed off, and human review/exception escalation required.
- A super-admin-only newsroom page and API. Updates validate all settings, require a reason and expected version, reject stale writes, and save an audit record with previous/next values and changed fields in the same MongoDB transaction.
- Explainable eligibility decisions for source state/authority, region, topics, candidate status, freshness, deterministic priority, distinct active sources, duplicate production, exact-URL published coverage, daily capacity and active-job limits.
- A five-minute BullMQ evaluator that only schedules while all automation switches permit it. It rechecks the settings version and candidate/source state inside a transaction before creating a deduplicated `evidence`-stage production record. The record starts queued with no outputs; no evidence or AI work is submitted.
- Automatic selection is recorded as `system:automation` with `selectionMode: automatic`; it does not impersonate the owner. Manual selection remains available and reuses the same deduplicated production record.
- The incoming-candidate workspace shows whether selection was manual/automatic and the latest saved decision and reason. The super-admin dashboard shows evaluation, selection, capacity, blocked and failed-handoff counts.
- Persisted candidate decisions distinguish selected work, existing-job duplicates, capacity waits, policy ineligibility and failed handoffs; reasons are available in the candidate details.

## Verification evidence

- The MongoDB portion of `npm run automation:verify-staging` passed against a uniquely named temporary database derived from the configured Atlas connection. The verifier dropped that database in its `finally` cleanup. It checked safe defaults, successful audited update, writer denial, stale-version rejection, two concurrent evaluator runs producing exactly one queued evidence-stage job and daily reservation, duplicate manual selection reuse, concurrent distinct-candidate capacity reservation, global pause and manual selection while paused.
- The owner reran the verifier with Redis available. The isolated Redis/BullMQ job completed successfully, and the script reported the uniquely named temporary Atlas database as verified after its cleanup path. The complete `npm run automation:verify-staging` run passed.
- `npm run check` passed: formatting, TypeScript, 97 tests and the Next.js production build. `git diff --check` passed.
- An earlier staging fixture failure copied MongoDB's generated internal `_id` into cloned records; the fixture now omits it. MongoDB verification passed with the corrected fixture.

## Operational boundary and remaining work

- Automatic candidate selection and job creation remain off. Turning them on is a super-admin policy choice; it creates only the evidence workspace. Evidence review and a human action are still required before research, drafting or any other AI stage.
- The global pause guards all OpenAI gateway calls plus research, draft and visual enqueue/worker entry points. A provider request already in progress can finish and its result is preserved. Queued research/draft records remain recoverable; a queued visual task caught by pause is marked for retry without calling the provider.
- The queue evaluator is serialized at one worker. Eligibility uses configured concurrency and daily/active-job ceilings; worker parallelism is not dynamically raised by the UI setting.
- Published-story exclusion currently matches exact canonical source URL. It does not perform broad semantic “related story” matching.
- The probe verifies a generic isolated BullMQ job, not the deployed production worker or full scheduler-to-owner journey. External AI/email/WhatsApp/payment providers, R2, production authentication and a complete story journey were not exercised. No production deployment or publication was attempted.
- Phase 4 work still includes workflow-level AI spend budgeting, full evidence-to-owner-packet journey, queue failure/recovery monitoring, broader duplicate/event matching, rights-cleared R2 integration, end-to-end owner pilot and the remaining gaps in `phase-4-status.md`.

## Files

- Settings and audit: `src/modules/automation/settings.ts`, `src/modules/automation/store.ts`
- Eligibility and handoff: `src/modules/automation/eligibility.ts`, `src/modules/automation/handoff.ts`
- Production selection: `src/modules/production/store.ts`, `src/modules/production/workflow.ts`
- Scheduler and worker: `src/worker/index.ts`
- UI/API: `src/app/newsroom/(protected)/automation/page.tsx`, `src/app/api/newsroom/automation/route.ts`, `src/components/automation-settings-form.tsx`
- Isolated verifier: `scripts/verify-automation-staging.ts`
