# Tech Stories Daily — brand migration status

**Phase 2 application migration: implemented; automated checks and desktop visual review passed.**  
**Live production domain cutover: separate milestone, not performed.**

## Identity source

src/modules/domain/brand.ts is the application identity source: Tech Stories Daily (TSD), public byline **Tech Stories Daily Team**, canonical URL default https://techstoriesdaily.com, English, en_KE, Africa/Nairobi, KES, palette, social image, logos and future media.techstoriesdaily.com boundary. Contact details and social handles remain empty until the owner confirms them.

The owner-supplied pack is preserved unchanged at public/brand/tsd/. The pack README proposes Ink #101820, Signal #FF6940, Paper #F6F5F2, and White #FFFFFF; it notes trademark clearance has not been performed. No new logo artwork was generated. Application uses the primary/reversed logo, compact monogram, favicon and social avatar.

## Application migration delivered

- Public header/footer, loading states, about/contact/editorial copy, article and category metadata, author index, premium/email copy, newsroom sign-in and admin shell use TSD branding.
- PUBLIC_SITE_URL controls canonical public URLs; APP_URL controls absolute app links for email, owner review and premium callbacks. Development supports localhost. Sitemap, news sitemap, RSS, robots, JSON-LD and metadata use configured/public TSD identity.
- A Next.js web manifest, favicon references, Open Graph/Twitter defaults and TSD theme colors are configured.
- New drafts use **Tech Stories Daily Team**. Existing "TDAG News Team" records remain schema-compatible and render publicly as the new team byline. Individual human names remain unchanged.
- scripts/migrate-legacy-bylines.ts reports affected article records in dry-run mode by default. It will only update authorName when explicitly invoked with --apply, non-production NODE_ENV, and TSD_BYLINE_MIGRATION_APPROVED=true; it does not rewrite revisions, timestamps, IDs, citations or audit records. It has not been run against any database.
- The prior owner login email and historical script fixtures may still contain admin@news.thedigitalagame.com; this is an account identifier, not a public contact address or brand reference.

## Preserved compatibility and deferred work

- Repository, package, PM2 process, MongoDB collection (articles), queue, security cookie and historical project-document identifiers are unchanged.
- Persisted generated-visual labels may retain the historical TDAG illustration name for provenance validation; new generated visual records use TSD illustration.
- Legacy bylines remain readable until an owner-approved non-production migration is reviewed. A future owner may choose to keep their historical display untouched; currently public projection maps institutional legacy bylines to the new team identity.
- Previous TDAG-era docs and dated workflow evidence remain historical records. Do not treat their old host/byline as current configuration.
- Existing article slugs, IDs, timestamps, sources, original attributions, revisions, approvals and audit logs are preserved.
- Existing Cloudinary placeholders and current media storage are not migrated in Phase 2. R2 upload and delivery belong to Phase 3; existing absolute media links need a future inventory before any host or asset changes.
- Payments and WhatChimp remain disabled; social media management remains out of scope.

## Verification status

`npm run check` passed: formatting, TypeScript, 77 automated tests, and Next.js production build. The build generated the TSD manifest route. Desktop local browser review confirmed the public homepage, Premium page and newsroom sign-in display the TSD identity/palette. Tests cover public URL configuration, RSS domain output, and legacy institutional byline compatibility.

Still unverified: tablet/mobile visual rendering, article JSON-LD and database-backed canonical metadata against a real published record, successful newsroom authentication/protected-route behavior, active MongoDB/Redis health, email/provider links in an account, production DNS/TLS/redirects, private edge access, sender-domain verification, and production smoke checks. The local visual review did not submit credentials. See `VERIFICATION_REPORT.md` for exact boundaries.
