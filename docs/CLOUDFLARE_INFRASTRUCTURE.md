# Cloudflare infrastructure — Phase 3.1 status

**Review date:** 2026-12-20 (Africa/Nairobi)  
**Primary zone requested:** `techstoriesdaily.com`

## Status

Cloudflare MCP is available to this session. The Cloudflare account ID is `04e888e5747ea1f771dab7e9fdb0873d`; zone `techstoriesdaily.com` is active. The complete phase evidence is in `docs/phase-3.1-status.md`.

On 2026-12-20, existing production buckets were retained, dev buckets were added, and Cloudflare attached both media custom domains. The public/private access distinction and TLS/DNS state were checked. No production DNS, data, or application credentials were changed. No test objects were uploaded.

| Resource / operation               | Status                                | Evidence / next step                                                                                                                       |
| ---------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Cloudflare MCP access               | Available                             | Used for read-only zone and R2 custom-domain status.                                                                                        |
| Account ID                          | Verified                              | `04e888e5747ea1f771dab7e9fdb0873d`, visible in the signed-in dashboard route.                                                              |
| `techstoriesdaily.com` zone         | Active                                | No root/www/email DNS changes were needed for Phase 3.1.                                                                                   |
| Production buckets                  | Present and reused                    | `tsd-public-media`, `tsd-private-media`; private public access disabled.                                                                   |
| Development buckets                 | Created                               | `tsd-public-media-dev`, `tsd-private-media-dev`; Standard class; `r2.dev` disabled.                                                        |
| Media domains                       | Active                                | Cloudflare-managed proxied DNS; ownership and TLS active for both exact hostnames.                                                         |
| R2 application credentials          | Unverified / blocked                  | Earlier dashboard snapshot showed a dev key after a failed revoke; owner now reports it is not visible. Connector cannot list R2 tokens. Do not use earlier one-time values. |
| CORS                                | Not needed by current upload path     | Next.js server mediates uploads; no direct browser-to-R2 upload path is active.                                                            |
| Cache                               | App metadata policy confirmed         | Public writes use `public, max-age=31536000, immutable`; private writes use `private, no-store`.                                             |
| HTTPS probes                        | Passed                                | Both media domains returned 404 for nonexistent probe object with TLS verification success.                                               |
| Live S3 object tests                | Blocked                               | Need safe replacement dev credentials before upload/read/delete checks.                                                                    |

## Planned resources

| Name                    | Environment | Access                                           |
| ----------------------- | ----------- | ------------------------------------------------ |
| `tsd-public-media`      | Production  | Public media only after approval and publication |
| `tsd-private-media`     | Production  | Private editorial, evidence and pending media    |
| `tsd-public-media-dev`  | Development | Disposable public media                          |
| `tsd-private-media-dev` | Development | Private development media                        |

The application now enforces these exact bucket pairs for each environment. This protects application configuration from pointing development at production buckets, but it does not replace Cloudflare credential-level isolation.

## Remaining authorized setup sequence

1. Revoke the unusable exposed dev key through Cloudflare and confirm it is inactive.
2. Create a new development-only key limited to the two dev buckets and required object operations. Never put the Cloudflare management token in app environment variables.
3. Store the new key in local `.env` without printing it or committing it.
4. Run non-sensitive upload/head/read/delete checks; prove private bucket access is denied over the public domain and public media resolves only through the public bucket domain.
5. Keep production credentials and production object operations out of Phase 3.1. Record any cache behavior using a test object and remove only the test fixture.

See [R2_CONFIGURATION.md](R2_CONFIGURATION.md), [MEDIA_STORAGE_ARCHITECTURE.md](MEDIA_STORAGE_ARCHITECTURE.md), and [DOMAIN_AND_DNS_CONFIGURATION.md](DOMAIN_AND_DNS_CONFIGURATION.md).
