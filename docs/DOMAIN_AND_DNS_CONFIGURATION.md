# Domain and DNS configuration — Tech Stories Daily

**Target public domain:** https://techstoriesdaily.com  
**Current app path model:** public publication and private newsroom share the Next.js app; newsroom is under /newsroom and /api/newsroom.  
**Future reserved product:** media.techstoriesdaily.com for a separate social media management product only.
**Production media:** assets.techstoriesdaily.com for the production public R2 bucket.
**Development media:** assets-dev.techstoriesdaily.com for the development public R2 bucket.

The production app/origin cutover remains unverified. Phase 3.1 configured only the two R2 media hostnames: Cloudflare-managed proxied records exist, R2 ownership and TLS are active, and live HTTPS probes passed. No apex/www/email DNS, Hostinger, Nginx, or app-origin records were changed. See `docs/phase-3.1-status.md`.

## Application URL contract

| Variable        | Purpose                                                                                       | Local                                                                                  | Production after cutover                                                |
| --------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| PUBLIC_SITE_URL | Canonical public pages, metadata, structured data, feeds and sitemaps                         | May be left unset (defaults to TSD apex), or set to local only for an isolated preview | https://techstoriesdaily.com                                            |
| APP_URL         | Absolute application links: confirmations, one-time login/review links, and payment callbacks | http://localhost:3000                                                                  | https://techstoriesdaily.com while newsroom stays on the same host/path |

publicSiteUrl() and appUrl() require HTTPS except on loopback. Relative API/UI requests are same-origin. The newsroom and premium cookies are host-only because no cookie domain is set; do not widen cookie scope to .techstoriesdaily.com. Production cookies are Secure, HttpOnly and SameSite according to their individual session flows. Production same-origin checks derive the host from the request/reverse proxy headers.

If the newsroom is later moved to a separate host, make that a separate security design: private VPN/IP allowlist at the edge and every API, separate host-only cookies, explicit CSRF/origin checks, and verified absolute link generation. Do not use the reserved media.* host for the newsroom or share its authentication.

## Cloudflare and origin checklist

The origin public IPv4/IPv6, Hostinger ports, Cloudflare proxy status and origin certificate status have not been provided or inspected. Therefore the DNS record values cannot safely be filled in here.

1. Confirm the production VPS public IP and whether IPv6 is supported; confirm the service origin and port with the deployment owner.
2. Back up the current Cloudflare DNS zone and record existing TTL/proxy settings before changes.
3. Add the apex (@) A/AAAA records only for verified origin addresses. Do not guess an address.
4. Decide www policy. Recommended: redirect www.techstoriesdaily.com to the canonical apex over HTTPS. If using a proxied CNAME, target the confirmed apex; configure a Cloudflare Redirect Rule for the permanent HTTPS redirect.
5. Configure Hostinger/Nginx virtual hosts for techstoriesdaily.com (and www if used), proxying to the confirmed Next.js origin port. Keep the worker process private and do not expose MongoDB/Redis ports.
6. Issue and validate TLS at the origin (Cloudflare Origin CA when proxying, or a publicly trusted certificate if direct traffic). Set Cloudflare SSL/TLS mode to Full (strict) only after origin certificate validation.
7. Configure Nginx forwarded host/protocol headers consistently; the app's production origin checks and secure-cookie logic rely on the reverse proxy producing correct HTTPS request information.
8. Verify apex HTTPS, www redirect, renewal, security headers, health route, canonical tags, metadata, feeds, sitemap, robots, email callbacks and owner review links from outside the origin network.
9. Confirm the newsroom edge allowlist/VPN in front of /newsroom and all /api/newsroom routes before exposing the domain. Do not treat noindex or application login as network privacy.
10. `assets.techstoriesdaily.com` and `assets-dev.techstoriesdaily.com` are attached through their public R2 bucket custom-domain settings and pass DNS/TLS probes. Keep `media.techstoriesdaily.com` unconfigured until the separate product is approved.

## Redirect and indexing policy

- Canonical target is the apex https://techstoriesdaily.com; do not publish www canonicals.
- The previous news.thedigitalagame.com domain must remain under owner control during any eventual cutover. Prepare a one-to-one permanent redirect for public routes while preserving article paths/slugs. Keep redirect TLS functioning for at least the agreed migration window. Do not redirect newsroom/admin API routes to a public page.
- PUBLICATION_LIVE=false keeps robots and sitemap output non-indexable. Set it true only after the production launch gate and separate owner authorization.
- Search engine verification tokens and social profile URLs remain unset until real values are supplied.

## Email and callback dependencies

Before enabling email, verify the new sender domain with Resend and publish only the provider-specified SPF/DKIM/return-path records. Add DMARC with an owner-approved policy and monitor alignment before enforcement. Set APP_URL to the production origin before issuing links. Do not send test mail without authorization.

Paystack and WhatChimp remain disabled. If later enabled, use the confirmed app URL for callback/webhook endpoints, update provider allowlists, and test on provider sandbox with the production trust boundaries documented separately.
