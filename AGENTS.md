# Tech Stories Daily — repository guidance

## Product and safety context

This repository is an existing application migration from TDAG News to **Tech Stories Daily (TSD)**. Read `docs/PROJECT_OVERVIEW.md` and `docs/CURRENT_STATE_AUDIT.md` for the current identity, system boundaries, evidence status, and active blockers. Historical `docs/phase-*-status.md`, `docs/project-brief.md`, and older roadmap entries may contain the former TDAG brand and stale status; do not treat them as current brand configuration or live verification.

- Public identity: Tech Stories Daily; `techstoriesdaily.com`; editorial byline `Tech Stories Daily Team`.
- Primary audience: Kenya; secondary: Africa; global technology when relevant to African audiences.
- Timezone: `Africa/Nairobi`; currency where applicable: KES.
- Editorial publication is human-controlled. AI output is advisory. Never add autonomous publishing, fabricated authorship, unsupported facts, or uncleared media.
- The everyday flow is `/newsroom/daily`; read `docs/DAILY_STORIES.md` before changing it.
- Do not enable payment or WhatsApp flows without account-level, end-to-end verification and explicit launch approval.
- Cloudflare R2 is the canonical media target. As of 2026-12-20, the account contains production and development public/private buckets, and both `assets.techstoriesdaily.com` and `assets-dev.techstoriesdaily.com` are attached to their public buckets with active ownership and TLS. Live HTTPS probes passed certificate validation. The local development R2 key fields are blank, so authenticated object-level integration is not complete. An earlier dashboard snapshot showed a dev token as active, but the owner now reports it is not visible; current token status is unverified because the Cloudflare connector cannot list R2 tokens. Do not use any earlier one-time values. See `docs/phase-3.1-status.md`.
- `media.techstoriesdaily.com` is a future social-media management platform domain, not an existing app feature.

## Repository and change safety

- Preserve uncommitted user changes. Inspect `git status` before edits; never reset, clean, or broadly revert the working tree.
- Follow the scope of the current approved phase brief. The Phase 0 documentation-only restriction applied only to Phase 0; Phase 2 allows application brand/config/docs work but not production DNS/hosting changes, database migration execution, external sends/payments or R2 migration.
- Do not read, print, copy, commit, or include secret values from `.env`. Use `.env.example` for names only. Report configuration status without disclosing values.
- Never run destructive migrations or remove existing media. Use isolated staging databases and disposable fixtures for integration probes.
- Distinguish source-code implementation from observed operational behavior. A route, test, or successful build alone does not prove provider or production readiness.
- Follow the local Next.js agent guidance below before changing Next.js code.

## Stack and verification

The current stack is Next.js App Router, TypeScript, Tailwind CSS, TipTap, MongoDB/Mongoose/native driver, Redis/BullMQ, OpenAI SDK, and Resend. Check `package.json`, `.env.example`, and the relevant code before assuming an integration exists.

Available checks:

- `npm run format:check`
- `npm run typecheck`
- `npm test` is not configured; use `npm run test`
- `npm run build`
- `npm run check` runs formatting, type checking, unit tests, and the production build

Record which checks ran and their actual result. Do not run provider or database probes unless their target is known to be non-production and the probe is safe.

## Next.js version-specific instructions

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
