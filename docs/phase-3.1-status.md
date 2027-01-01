# Phase 3.1 — Cloudflare infrastructure configuration

## Completed locally

- Installed Cloudflare's agent skills globally, including Cloudflare and `cf-cli` guidance.
- Registered the official Cloudflare MCP endpoint in Codex and completed OAuth with the Minimal consent option.
- Added environment-specific R2 bucket-name validation and test coverage for development, staging and production separation.
- Updated `.env.example`, domain/R2 setup documentation and agent guidance with production/development media domains and bucket responsibilities.

## Cloudflare account work — evidence checked 2026-12-20

The authenticated Cloudflare connector and the user's already-signed-in Chrome dashboard were used. Account ID is `04e888e5747ea1f771dab7e9fdb0873d`; zone `techstoriesdaily.com` is active. Existing production buckets were reused and two dev buckets were created.

| Resource | Observation | Evidence / remaining work |
| --- | --- | --- |
| Production buckets | `tsd-public-media` and `tsd-private-media` exist; private bucket has public access disabled | Existing resources reused. Earlier dashboard observation showed private bucket Standard storage and 0 B for the displayed window. |
| Development buckets | `tsd-public-media-dev` and `tsd-private-media-dev` created | Both are Standard class; `r2.dev` endpoints remain disabled. |
| Zone and media DNS | `techstoriesdaily.com` active; `assets` and `assets-dev` CNAMEs are Cloudflare-managed, proxied, auto TTL | No apex, www, email, or unrelated DNS records were modified. |
| R2 custom domains | Both hostnames attached to matching public buckets; ownership active and SSL/TLS active | Read from Cloudflare R2 custom-domain API on 2026-12-20. |
| Public HTTPS | Both public media hostnames resolved and returned HTTP 404 for a nonexistent probe object | `curl -I`; TLS verification result 0 for both. HTTP 404 is expected because the probe object does not exist. |
| CORS and cache | No bucket CORS configured; public objects get immutable one-year cache metadata and private objects are no-store in the application | Browser uploads are server-mediated; no browser-to-R2 direct upload is active, so CORS is not required by the current path. No zone-wide cache rule was added. |
| Dev R2 credentials | Local `.env` credential fields are nonblank (values were not printed) | Live use against both dev buckets passed. Token metadata and whether access is denied to other buckets remain unverified. |
| Live dev object operations | Passed | A random private object passed put/head/read/delete; a separate public object passed put, HTTPS GET through `assets-dev.techstoriesdaily.com` with immutable cache header, and delete. The private key returned 404 from the public host. Probe keys were removed. |
| Application route integration | Partially verified | The R2 S3 endpoint, credentials, dev buckets and public domain work. The authenticated Next.js newsroom upload endpoint plus MongoDB lifecycle were not exercised end to end. The public article route still proxies approved media from the private bucket; it does not use direct public-bucket promotion. |

The Cloudflare MCP connector does not expose R2-token inventory. The locally configured credential successfully performed the tested operations on both development buckets. Its exact token scope and access to unrelated/production buckets were not tested. Do not infer least privilege from a successful dev probe. Do not pass earlier one-time values into app configuration.

## Exit gate

Phase 3.1 is **partially complete**. Buckets, DNS, custom-domain activation, HTTPS and direct development object operations are verified. The remaining gate is to inspect/confirm token scope and complete the authenticated application upload/media-record lifecycle test. Production object operations were not attempted.
