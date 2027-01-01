# Tech Stories Daily core workflow

The product helps readers understand technology and discover relevant
opportunities. Readers choose their interests and receive a useful email digest.
Kenya and Africa are priorities where the evidence supports their relevance.

## Editorial workflow

1. Monitor approved public sources on a schedule. Collect links, dates and
   summaries, deduplicate related reports and retain the source relationships.
2. Show promising topics and opportunities in Opportunities. Explain relevance,
   recency and supporting sources. Check opportunity eligibility, official links
   and deadlines before approval.
3. Prepare a plain English article from verified evidence. Explain unfamiliar
   terms, practical implications and limitations. Use an approved cover and
   documented attribution. Preserve source links.
4. Run citation and quality checks. An editor reviews the complete packet.
   The owner approves the current revision for publication.
5. Match published stories and verified opportunities to consented reader
   preferences. Deliver a scheduled email digest and record delivery outcomes.
   Readers can unsubscribe and change their preferences.

## Security boundaries

- Staff authentication and role checks protect newsroom operations. Use
  secure cookies in production and enforce same-origin checks on mutations.
- Fetch only approved HTTPS sources, restrict private network addresses,
  limit response sizes and reject unsafe redirects. Treat fetched content as
  untrusted input to AI tasks.
- Keep API keys server side. Keep unapproved media private. Validate evidence,
  provenance and revision binding before publication.
- Require confirmed email consent. Suppress unsubscribed, bounced and
  complained addresses. Verify provider webhooks and use idempotency keys.
- Keep spending controls, rate limits and an emergency pause. Paid generation
  and external delivery require configured limits and explicit launch approval.
- Keep publication human controlled and audit decisions.

## Current implementation

Source collection, clustering, opportunity records, research and draft workers,
editorial review, email confirmation and provider adapters exist. Opportunity
discovery and personalized email digest delivery need end to end completion.
The existing premium delivery policy provides a starting point for matching
interests, but active WhatsApp and payments require separate verification.
Automation defaults are paused and paid execution is disabled.

## Delivery priorities

1. Harden source fetching, staff access, secrets and consent handling.
2. Connect discovery to one clear Opportunities and Topics workspace.
3. Complete the existing research, writing and review handoffs.
4. Add reader preferences and a scheduled digest using published stories and
   verified open opportunities.
5. Verify the full journey with isolated mocked providers, including opt out,
   duplicate prevention, failures and spending limits.
6. Obtain owner approval before enabling live delivery or paid automation.
