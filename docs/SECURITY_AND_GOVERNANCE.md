# Security, privacy and editorial governance assessment

## Controls present in code

- Server-side staff sessions and RBAC in `src/modules/newsroom/auth.ts`, `policy.ts`, `store.ts`; password hashing and session tokens are covered by tests.
- Same-origin protection on staff mutation endpoints (`src/modules/newsroom/http.ts`, `security.ts`), role checks on story transitions and owner-only approval/publication rules.
- Revision-bound story transitions, audit/history records, secure review-link token binding/expiry/one-time consumption.
- HTTP headers include content-type sniffing, frame denial, referrer and permissions policies; newsroom/Premium responses are no-store/noindex with restrictive framing/form CSP in `next.config.ts`.
- Collector blocks private/loopback targets in tests; SSRF controls and checked redirects apply to selected collection/media flows.
- Premium/payment switches default closed; payment webhook verification uses raw-body HMAC and server-side provider verification.

These are code-level findings. Production network enforcement, domain/cookie settings, real operator access, backup/restore and monitoring were not verified.

## Critical deployment/security gaps

1. **Newsroom network privacy is not deployed.** `docs/newsroom-private-access.md` states that production must restrict `/newsroom*` and `/api/newsroom*` at Nginx to an owner-approved VPN/IP list. App login/noindex does not hide the endpoint from public reachability. Test both allowed and denied networks before launch.
2. **Atlas DNS/connectivity unresolved.** A local `resolveSrv("_mongodb._tcp.cluster0.jjupokl.mongodb.net")` call from this restricted audit process returned `ECONNREFUSED` from the resolver. This is inconclusive about Atlas DNS or credentials. The previously reported local `ENOTFOUND` is a name-resolution error; distinguish local DNS/network restrictions from malformed URI, Atlas allowlist, auth, TLS and server selection with owner-controlled DNS and a secret-safe connectivity check.
3. **Secret management unverified.** `.env.example` lists secrets, but no deployment secret store/rotation process was verified. Keep `.env` untracked; rotate any credential ever exposed in chat/logs. Never log connection strings or tokens.
4. **MFA/recovery/session admin**: account recovery/MFA and full session-management workflows remain open in historical security/backlog notes; verify current implementation before calling them present.
5. **CSP is partial.** Newsroom/Premium route headers constrain framing and form actions but do not provide a full nonce/hash script policy. Review deployed effective headers and avoid unsafe inline/script patterns.
6. **Operational monitoring**: structured worker logs exist, but central log retention/alerts, queue lag monitoring, backups, restore drills, incident contacts and rate limiting at proxy are unverified.
7. **Privacy/legal**: consent, retention, deletion, terms, privacy, correction and rights procedures need owner/legal review before collecting subscribers or opening submissions.
8. **DNS/domain changes**: domain control is reported by owner, but DNS records, registrar locks, TLS, mail authentication (SPF/DKIM/DMARC), redirects and access boundaries are unverified.

## Governance requirements

- Agent outputs remain advisory with source/evidence provenance; named human editor resolves exceptions; owner retains publication authority.
- Preserve published revision/correction history and audit actor, time, decision, reason and exact revision.
- Distinguish conceptual generated artwork from event photography; require explicit rights/provenance and human approval.
- Use least-privilege staff/provider accounts and environment-specific keys; document rotation and revocation.
- Keep payment, premium messaging, mass email and live publishing disabled until separate launch approvals and account-level proofs pass.
