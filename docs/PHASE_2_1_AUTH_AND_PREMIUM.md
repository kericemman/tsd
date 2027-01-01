# Phase 2.1 — Premium and authentication implementation ledger

**Status:** Local implementation complete; provider-connected verification and production configuration remain open.

## Implemented

- Editorial Premium page with current/planned labels, free-vs-premium comparison, FAQ and configured KES plans. It does not imply that registration creates a paid entitlement or that email/WhatsApp delivery is live.
- Public `/sign-in`, `/register` and `/forgot-password` experiences. Account creation is controlled by `PUBLIC_ACCOUNTS_OPEN`; default is closed. New email/password accounts must verify their email before session creation.
- Existing magic-link sign-in remains supported at `/premium/sign-in` for compatibility.
- Magic links now authenticate existing verified accounts only. Existing members can add a password from their authenticated account; changing a password requires the current password. This avoids duplicate subscriber records and preserves access for earlier link-only accounts.
- Password reset links are random, single-use, expiring after 30 minutes, rate limited, and return the same user-facing response regardless of whether an account exists. Reset revokes the user's existing sessions.
- Public password visibility control is reusable and used on subscriber and staff sign-in, registration, and reset forms. Passwords are scrypt-hashed using the existing newsroom security utility.
- Google authorization-code flow with server-held client secret, database-backed one-time state, nonce, PKCE, locally verified ID-token signature/audience/issuer/expiry/email claims, and account lookup by stable Google subject. Registration through Google requires explicit Terms/Privacy acknowledgement and saves its timestamp. Google sign-in only accepts an already linked Google identity; it cannot silently create a new account without that registration consent. An existing account is never linked solely because its email matches. New public account creation remains gated by `PUBLIC_ACCOUNTS_OPEN`.
- Redirect destinations are constrained to local public paths; newsroom paths and external URLs are rejected. Selected plan IDs are validated and carried through sign-in, registration verification and Google return.
- Public header reflects subscriber auth state. Staff accounts remain isolated in the staff store and do not get created by subscriber or Google signup.
- Five supplied Premium visuals are optimized to WebP and placed intentionally across the photo carousel, benefits, product illustration, plan section and closing Nairobi scene.
- No public staff invite/role assignment UI existed in this codebase. Authorized staff provisioning remains `npm run staff:create` and owner/admin-controlled; no web self-registration was added. Existing roles and protected owner safeguards remain unchanged.
- Paystack and WhatChimp remain disabled by their existing feature flags and no live provider calls were performed.

## Google Cloud configuration

Create a **Web application** OAuth client in Google Cloud Console and configure:

- Development authorized redirect URI: `http://localhost:3000/api/premium/auth/google/callback`
- Production authorized redirect URI: `https://techstoriesdaily.com/api/premium/auth/google/callback`
- Authorized JavaScript origins: not required by this server-side authorization-code flow. Do not add broad wildcard origins.
- Environment: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`. Set the production redirect URI in the deployment secret/environment store; never commit credentials.
- Public Google buttons appear only when both client ID and secret exist. Configure `PUBLIC_ACCOUNTS_OPEN=true` only after final Terms and Privacy text has been approved and email verification is ready. Google sign-in can serve already linked accounts while new registration is closed.
- The current `/terms` and `/privacy` pages are still labeled as drafts. Keep account registration closed until those pages are finalized.

Google identity claims are verified locally against the OIDC discovery document's JWKS, with keys cached in process according to the provider's cache headers. See Google's [OpenID Connect reference](https://developers.google.com/identity/openid-connect/openid-connect); its tokeninfo endpoint is explicitly intended for debugging rather than production.

## Verification and remaining gates

- Automated tests cover public redirect constraints, selected-plan preservation, Google ID token signature and key-claim validation, plus existing project tests.
- Formatting, TypeScript, tests and production build are run and recorded in `VERIFICATION_REPORT.md` when available.
- Google provider journey is **not live-verified** until a real configured client completes sign-in and registration. Resend email verification/reset delivery also needs a provider-connected check.
- MongoDB-backed account creation and session flows require a reachable Atlas instance. This local implementation does not claim the current machine can connect to Atlas.
- Desktop/mobile visual review is local and does not substitute for physical-device or accessibility testing.
- No existing active subscription or external payment provider was exercised. Plan catalogue visibility is configuration-driven; checkout must remain off until its separate Paystack verification phase.
