# Step 2 security controls

The gateway checks scoped authorization and global pause where applicable,
reserves a daily request slot and a configured monetary ceiling, and disables
SDK retries. Reservations use Nairobi calendar dates and persist in MongoDB.
The ceiling is an operator estimate. It is not a provider billing guarantee.
Set it conservatively for the selected model, input and output limits, and
image dimensions before enabling paid work. A zero daily budget blocks calls.

The automation page displays configuration status without exposing keys.
Staff authentication, role checks, private media, evidence validation,
human publication approval, email confirmation, signed unsubscribe links and
verified webhook handling remain in place. Webhook processing marks events
handled after applying suppression so failed writes can be retried.

The isolated budget verifier passed twelve concurrent reservations against a
three-slot budget, persisted totals, Nairobi date rollover and zero-budget
denial. It made no provider requests.

Live model availability, key validity, actual provider pricing and end-to-end
email delivery remain unverified. Configure an owner-approved budget and
validate provider pricing before live use. Automated publication remains
disabled.
