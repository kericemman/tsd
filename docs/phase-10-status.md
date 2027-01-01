# Phase 10 status — Premium billing and personalized WhatsApp

Phase 10 is **in progress and disabled for customers by default**. Signup and checkout require separate explicit feature switches. No Premium WhatsApp send is exposed. Earlier Phase 8 and 9 exit gates are also open.

## Implemented foundation

- Premium onboarding validation for email, E.164 phone, country, personas, interests, regions, opportunity types, delivery style, and independent WhatsApp/email consent.
- Configurable active KES plans in `PREMIUM_PLANS_JSON`. No price is hardcoded. An empty setting exposes no plans.
- Paystack backend initialization and verification functions. The signed webhook checks the raw body with HMAC SHA512, verifies the transaction server-side, compares reference, KES currency and amount to a stored attempt, then updates a MongoDB payment ledger and subscription in a transaction. Duplicate references do not create another entitlement. The payment return page never activates access.
- A MongoDB-backed subscription truth source with payment-period extension for repeat payments, period-end cancellation, expiry and WhatsApp pause controls.
- A deterministic WhatsApp eligibility and matching policy with explicit consent, active period, quiet hours in Nairobi, delivery-style thresholds, frequency caps and recipient/story/template idempotency keys.
- Email-link customer sign-in with 15-minute one-time tokens, verified email identity, 30-day revocable server sessions, private account page, consent and profile form, and a guarded checkout route. The customer ID and email are taken from the session, never the form. Email links require a confirmation click to prevent preview scanners from consuming them.
- Closing new signup does not lock out existing Premium members. The sign-in form stays available, but when `PREMIUM_SIGNUP_OPEN=false`, it only sends links to existing accounts and cannot create new users. Its response does not reveal whether an email address exists.
- `/premium` explains the coming service without publishing untested prices. `PREMIUM_SIGNUP_OPEN` and `PREMIUM_CHECKOUT_OPEN` are both `false` by default. Checkout is visible only after the customer saves a profile and active KES plans are configured.
- Premium now shares the publication header and footer. The public page explains the value, delivery choices and launch state; sign-in uses the same shell. Account setup separates role, focus and delivery into three steps, including up to three secondary roles. WhatsApp number is requested only when the customer opts into WhatsApp; the server validates that combination too.
- WhatsApp eligibility now also requires a verified phone record matching the current number. Editing the number invalidates any previous verification. No verification provider flow exists yet, so no saved number is currently eligible for delivery.
- Customers can pause or resume Premium WhatsApp delivery, revoke WhatsApp permission, and request cancellation at the end of their paid period. Revocation clears the consent timestamp and requires a fresh opt-in. A five-minute worker cycle expires ended subscriptions and checks a bounded batch of pending payments against Paystack; the owner-only Premium operations page can also start reconciliation and inspect aggregate billing counts and recent attempts.

## Required before enabling Premium

- Test the customer email-link flow against a real Resend sender and mailbox, including expired/replayed links, session revocation and account recovery. Verify WhatsApp number ownership before enabling WhatsApp delivery; the onboarding form currently validates E.164 format but cannot prove phone ownership.
- Run account-specific end-to-end checkout, webhook, duplicate event and payment reconciliation tests in a Paystack test account before setting `PREMIUM_CHECKOUT_OPEN=true`.
- Confirm the actual Paystack account supports the selected KES channels and recurring/renewal flow. Test activation, repeat payment, failed/pending payment, cancellation, grace, expiry and restoration with provider events. The reconciliation code and support page now exist but have not been verified against a live or test Paystack account.
- Configure real KES plan amounts and periods, `PAYSTACK_SECRET_KEY`, production callback, and publicly reachable signed webhook URL. Use test keys and small test plans first. Do not expose the secret to the client.
- Complete a WhatChimp account-specific template, send, contact sync, opt-in, delivery status and webhook validation. The `MessagingProvider` interface exists, but no WhatChimp send implementation is enabled because its template/phone ID/payload and webhook behaviour need confirmation in the actual account.
- BullMQ delivery queue, eligibility snapshot at send time, durable idempotency, retries, provider status audit, opt-out sync and delivery support dashboard. Customer pause/resume controls exist; never use WhatChimp labels as the entitlement source.
- M-Pesa stays disabled until both collection and repeat-payment/renewal behaviour are proven behind a payment abstraction.

**Exit gate remains open:** no end-to-end paid transaction or WhatsApp delivery has been run. Keep public pricing and checkout hidden until the above account-specific tests and consent controls pass.
