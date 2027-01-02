# Daily stories

The short route from trending news to a published story and a daily email. The owner uses one page, `/newsroom/daily`. The older, longer story process is still there for special reports.

1. **Collect.** The worker reads the active news feeds. "Add the starter feeds" adds eleven: Kenyan, African and global news, and two sites with opportunities for Africans.
2. **Pick.** At the chosen hour, headlines about the same event are grouped. Stories covered by several publications rank first, and Kenyan and African stories get a head start. That is judged by the places and companies named in the headline and summary, not by where the publisher is based.
3. **Research and write.** The researcher agent reads up to three source pages and writes a plain-language article.
4. **Verify.** A separate verifier agent checks every part against the sources. Unsupported paragraphs are removed. A story is held back when its headline, introduction or email summary is unsupported. It also writes the closing section "How well confirmed is this?", which readers and the owner both see. Code also flags figures that no source contains.
5. **Pictures and video.** The cover is the source's own lead picture, with credit, when it is at least 600 pixels wide and not a logo. Nobody checks its licence, and the Today page says so; one button there makes an AI cover instead. Only a story without a usable source picture gets an OpenAI illustration. Readers see "Illustration"; the newsroom keeps the record that it is AI-made. A YouTube video embedded in a source can be embedded in the story. A source's picture is added inside the text only when the owner ticks that they have permission.
6. **Approve.** Each approval is saved for the version that was read, so an edited story waits again.
   Nothing is public until the owner presses Publish.
7. **Email.** "Publish and send email" queues one email to confirmed subscribers. Each person gets it at most once.

## Limits

- The daily flow has its own on and off switch and its own AI limit: USD 1 a day by default, for text and pictures together, reset at midnight in Nairobi. It is separate from the settings under Automation controls.
- Each text request sets aside 2 US cents and each cover 10. If a cover costs more, the difference is added afterwards, so one cover can take the total slightly over the limit.
- `AI_DAILY_CALL_LIMIT` still applies. Five stories with covers need 15 requests.

## Server settings

`OPENAI_API_KEY` and a running worker (`npm run worker:start`, which needs Redis) are required. Covers need the `R2_*` settings. Email needs `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `EMAIL_TOKEN_SECRET` (32 characters or more). Publishing needs `PUBLICATION_LIVE=true`, and signup needs `EMAIL_SIGNUP_OPEN=true`.

Signup also works before email is set up. Addresses are saved as unconfirmed, and the Today page shows how many are waiting. Once the email settings are filled in, the worker sends each person a confirmation link. Nobody gets the daily email before confirming.

### Reader preferences

Readers choose topics, places and newsletters when they sign up. The lists and the matching rule are in `src/modules/email/preferences.ts`, and the choices are saved on the `emailSubscribers` record. Each reader's daily email holds only the stories that match, and a reader with no match that day gets no email. These are free newsletter settings and have nothing to do with Premium access.

- Only "Daily technology briefing" and "Technology opportunities" are offered. Nothing sends a weekly roundup or breaking news yet, so add those choices together with their senders.
- An address has one record. A new signup replaces the choices of an unconfirmed one. A confirmed subscriber who signs up again keeps their settings and gets a private link by email to change them, because anyone can type someone else's address.

## WhatsApp later

`buildDigest` in `src/modules/daily/newsletter.ts` returns the day's stories without any email formatting. A WhatChimp sender can use the same digest and its own delivery records.

## Writing rules

The owner's rules and examples on the Writing style page (`/newsroom/editorial-voice`) go to the researcher agent with every story. They decide style and structure. They cannot allow facts that the sources do not contain.

## Stories for chosen sections

`npm run daily:topics -- ai fintech opportunities` prepares one story for each section named and adds them to today's page. `npm run daily:topics -- --list` shows what would be picked, without AI. Sections are recognised by words in the headline (`src/modules/daily/topics.ts`).

Opportunities come from two sites that list openings for Africans. A story is held when the writer finds nothing that says Africans can apply, or when the closing date has passed. The owner is reminded to open the application link.

## Trying it once

`npm run daily:once` reads the feeds and prepares one story for approval without Redis or the worker. It uses the paid AI within the daily limit, never publishes or emails, and puts the settings back afterwards.

## Checking it

`scripts/verify-daily-staging.ts` runs the whole flow against an empty database named `tsd_daily_test...`, with stand-ins for the AI, web pages and email.
