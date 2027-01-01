# Phase 9 status — owner approval and free selective distribution

Phase 9 is **in progress**. The newsroom has a human-only approval path, a mobile-responsive owner review page, and a review decision audit. The owner can approve, publish, schedule for manual publication, return to the editor, request research, hold, or reject. Publication now requires the same super-admin account that approved the story and `PUBLICATION_LIVE=true`; the control is disabled while the site is offline. Quality checks run before owner review, approval, scheduling, and publication.

One-time owner review links are signed, expire after 30 minutes, require the authenticated super-admin account, bind to the story revision, and are atomically consumed. Configure `OWNER_REVIEW_LINK_SECRET` (at least 32 characters) and the correct `APP_URL` before issuing links. These links authorize opening the review screen only; they cannot publish from a WhatsApp message.

## Remaining before the Phase 9 exit gate

- WhatChimp owner-review template, account-specific send behaviour, link handoff and delivery confirmation. The current editor generates a link for copying; it does not send it. The production IP allowlist/VPN must permit the owner to open it on mobile.
- Review screen previews for final email and WhatsApp distribution, audience scoring, and a post-publication confirmation based on provider evidence.
- Recipient profiles and consent controls: primary/secondary persona, interests, geography, follows, email mode and explicit consent updates.
- Deterministic relevance scores with transparent explanations, configurable weights and suppression rules.
- First-class DailyBrief and selective Resend delivery: preview, selected recipients, as-relevant/daily/weekly/opportunities modes, quiet rules, frequency caps, unsubscribe and delivery audit. The existing email subscription and confirmation flow is foundational but does not send editorial briefings.
- BullMQ delivery jobs with idempotency, retry and outage recovery, plus a distribution dashboard based on queued/sent/delivered/failed provider evidence.
- Inbound WhatsApp webhook authentication and replay handling for future commands. Direct WhatsApp publication must remain disabled.

**Exit gate remains open:** provider credentials and templates must be configured and tested against the actual accounts; a mobile owner review and a consent-respecting delivery must be observed end to end, including retry and duplicate protection. Do not enable bulk email or claim completion from a successful build alone.
