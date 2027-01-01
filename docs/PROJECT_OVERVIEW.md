# Tech Stories Daily — project overview

**Identity:** Tech Stories Daily (TSD)  
**Primary domain:** `techstoriesdaily.com` (registered through Cloudflare; DNS/application cutover not verified)  
**Primary market:** Kenya; **secondary:** Africa; **coverage:** global technology with African relevance  
**Language/timezone/currency:** English / `Africa/Nairobi` / KES when applicable  
**Default byline:** Tech Stories Daily Team

## Product

TSD is an editorial technology publication with a public reading experience and a private newsroom. The newsroom is intended to automate research and story preparation while reserving editorial decisions and publication for accountable humans. The owner's desired day-to-day role is to review a complete, evidence-backed packet and make a decision—not to manually gather every lead, research, write, or source images.

Future areas are separate in scope: personalized subscriber intelligence and premium WhatsApp delivery; and a social media management platform at `media.techstoriesdaily.com`. Neither future domain implies those products are complete or ready to launch.

## Existing project

This is a continuation/rebrand of the existing TDAG News repository, not a rebuild. The codebase is a Next.js App Router modular monolith with a separate BullMQ worker. It already contains public publication routes, a staff newsroom, source collection, AI-assisted production stages, owner review controls, and a disabled-by-default Premium foundation. See `CURRENT_STATE_AUDIT.md` for evidence levels and blockers.

## Editorial invariants

- AI can assist research, classification, citation checks, media discovery, explanatory visuals, relevance and drafting. AI is not an author or publisher.
- Stories must be original, source-supported and human-reviewed. Facts, source relationships, image rights and generated-media provenance must remain visible.
- Only an authorized human owner can approve and publish. Automatic publishing is disabled.
- Public authors are real, approved people or the TSD team identity; never invent AI authors.
- Payment and WhatsApp delivery stay disabled until independent provider and end-to-end verification.

## Current brand migration posture

Phase 2 application branding is implemented in the source tree: supplied TSD logos, centralized identity, public metadata/feeds/canonical URL defaults, email copy, newsroom identity, new draft byline and compatibility projection for old institutional bylines. See `BRAND_MIGRATION_PLAN.md` for implementation details and verification status. The live production domain cutover is not complete. Historical docs, package/process/database names and the existing owner login identifier still contain TDAG-era strings for traceability or compatibility. Cloudflare R2 remains Phase 3 work.
