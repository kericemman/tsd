# AI-assisted editorial architecture

## Design

AI is invoked through the internal structured-task gateway. Workers receive durable BullMQ jobs, read/write versioned MongoDB artifacts, and do not have owner permissions. Research and drafting inputs are evidence-bound. Model output is schema validated, references are checked against saved artifacts, and external source text is treated as untrusted instructions.

## Responsibilities currently represented

| Responsibility          | Current implementation                                                                                                          | Boundary                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Source discovery        | Collector source registry, RSS/Atom fetch worker                                                                                | Public/authorized feeds only; no restricted scraping                                                                               |
| Candidate assessment    | Metadata classification and deterministic priority score                                                                        | Advisory; no truth determination                                                                                                   |
| Clustering              | Canonical URL and conservative title/date matching                                                                              | Semantic embeddings are optional; independent-source relationships still need stronger modelling                                   |
| Research                | Evidence-bound production research agent                                                                                        | Runs after human evidence sign-off; advisory, not independently verified                                                           |
| Media discovery         | Official-page image metadata discovery                                                                                          | Pending rights until a human records permission and credit                                                                         |
| Drafting                | Production draft agent using reviewed evidence/research                                                                         | Draft output requires editor review                                                                                                |
| Citation/fact review    | Revision-bound structural citation audit and editor quality gates                                                               | AI/structural checks cannot establish truth                                                                                        |
| Production coordination | BullMQ queues, versioned stages, explicit retries, persisted Phase 4.1 selection controls and candidate-to-evidence-job handoff | Candidate handoff creates an empty evidence-stage job only; full stage chaining and operational queue acceptance remain incomplete |

## Gateway controls and limitations

`src/modules/ai/gateway.ts` records task, model, prompt version, duration, status, and token usage where returned. It caps input size and daily call count, validates JSON schema, bounds timeouts/retries and stores no provider response. The current structured task path selects the fast model; per-task model routing is not yet wired. Call counts are not cost accounting. A configurable monetary budget and operational control-center UI remain open.

## Workflow safety

Source text is passed as evidence, not as instructions. Provider output must match a strict schema. Production agents cannot call story approval/publication operations. Editorial actions remain protected by server-side staff role and revision checks. A queue retry must not be treated as a reason to repeat a paid AI call where a saved artifact already exists; idempotency and stage artifact binding are required.

## Unfinished integration

Automatic candidate-to-production handoff is implemented but remains disabled and globally paused by default. Super-admin settings are persisted in MongoDB with version checks and an audit trail. The BullMQ evaluator creates only a queued evidence-stage production record; it does not prepare evidence or submit paid AI work. A temporary-Atlas staging verifier passed database settings/handoff checks, but Redis/BullMQ runtime acceptance has not yet been run. Monetary spend budgets, per-task model routing, full stage chaining and an owner-approved end-to-end pilot remain open in Phase 4. See `phase-4.1-status.md`.
