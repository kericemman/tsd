# AI provider and cost management

## Current controls

The internal gateway currently enforces `AI_DAILY_CALL_LIMIT` using a MongoDB daily reservation record, caps serialized input with `AI_MAX_INPUT_CHARS`, validates structured JSON output, uses bounded provider timeouts/retries and records task/model/prompt version/status/duration plus token usage when returned. A daily call ceiling limits request count; it does not estimate or guarantee a KES/USD spend ceiling. A failed provider request consumes a reservation.

Structured tasks currently use the configured fast model. Embedding and image tasks use their configured model fields. Provider integrations can be invoked by explicit staff queue actions; there is no live, persisted monetary budget setting or owner-facing cost control center.

## Required controls before automatic production

- Persisted per-task model selection and allowed-model policy.
- Daily and monthly monetary budgets, reservation/reconciliation semantics and currency conversion source.
- Per-story spend ceiling and maximum paid AI stages.
- Owner-controlled pause/resume, queue concurrency and automatic candidate threshold.
- Token and provider cost capture by task/story, with actual versus estimated labels.
- Alerting and hard-stop behavior on budget exhaustion.
- Retry rules that do not repeat a successful paid stage after a downstream failure.
- Prompt versions/evaluation history and a safe manual override audit.

## Safety policy

Keep automatic story selection and paid generation off until policies are persistent, tested and authorized. Do not make a live provider call as part of testing unless it is explicitly within the owner's budget. Treat feed/article contents as untrusted data and never send credentials or unnecessary private information to models. A usage count or token count must not be represented as exact monetary cost without a verified price schedule and model-specific calculation.
