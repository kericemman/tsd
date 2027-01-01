# Source registry and collection

## Record and approval

The collector stores source name, website/feed URL, feed type, region, topics, authority class, interval, access notes, optional credential reference, status, approval identity, validators and last/next fetch timestamps. New records start `proposed`. An editor or super admin can activate or pause a source; active non-manual feeds require HTTPS. Secrets are references and must not be pasted into editorial notes.

## Collection behavior

The BullMQ source worker reads due active RSS/Atom sources. The collector uses ETag/Last-Modified where available, bounds network destinations against private/loopback targets, parses RSS/Atom without DTDs, normalizes HTTP(S) links and records fetch outcomes. A unique `(sourceId, canonicalUrl)` index prevents duplicate candidate insertion from one source. Failures use delayed retry and source-level exponential next-fetch delay. The worker schedules due sources and unclustered candidates every five minutes.

## Candidate quality and limitations

Candidate records preserve source, URL, headline, summary, content hash, detected/publication times, region, topics, authority and unverified state. The priority score is explainable: geography (0–30), authority (0–30), freshness (0–30) and topic coverage (0–10). It helps order a human queue; it does not verify facts, audience impact or newsworthiness. It currently has fixed code weights.

Current feed collection is not a general web crawler. Newsletter, social, press-release and official API adapters are not generally connected. Candidate content may be a feed excerpt rather than the full primary document. Clustering is conservative and does not yet distinguish syndication, independent confirmation and common-source repetition with a complete source graph.

## Operator checklist

1. Review source identity, geographic scope, topics and authority before activation.
2. Record access and reuse restrictions; do not bypass paywalls or authentication.
3. Monitor fetch history, unchanged responses and failures.
4. Triage candidate recency and source origin before research.
5. Keep all candidate verification states unverified until evidence review.

Automatic story selection remains disabled and unconnected. Do not infer that active source monitoring means stories are automatically researched or drafted.
