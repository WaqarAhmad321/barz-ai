# WhatsApp: lessons

- **L-WA-01** Throw inside the linking transaction when the link is refused, so the spent code rolls back. *Prevents:* an artist's code burned by someone else's phone. *Test:* J-WA-01 "refuses a phone already linked to another artist"
- **L-WA-02** Mount integration routes before the Origin check and the session loader, and give them their own body limit. *Prevents:* every n8n call answering 403 `origin_rejected`, and a session cookie opening a service route. *Test:* J-WA-02
- **L-WA-03** Journeys that write TTL-indexed rows start the fake clock at real time. *Prevents:* MongoDB's TTL monitor deleting a code or message id written with a date weeks in the past, mid-test. *Test:* J-WA-03
- **L-WA-04** Check expiry in the query as well as by TTL. *Prevents:* an expired code still working for up to a minute until the TTL monitor runs. *Test:* J-WA-01 "refuses expired codes"
- **L-WA-05** Schemas in `*.model.ts` must be exported for `pnpm gen:docs` to see them. *Prevents:* an empty SCHEMA.md and a failing generated-docs test. *Test:* `server/test/generated-docs.test.ts`
- **L-WA-06** Take the pending choice with one `findOneAndDelete` before parsing the message. *Prevents:* a choice answered twice by a redelivered or quick second message, and a stale choice capturing an unrelated "2" later. *Test:* J-WA-07 "asks which song, then adds to the second on '2'"
- **L-WA-07** Fall back on any `AppError` from the AI parser, not a list of AI error classes. *Prevents:* a new limit (the parser's own rate limit, the input cap) turning a plain command into a 429 or 400 for n8n, which then sends nothing. *Test:* J-WA-06 "falls back to keywords when the AI is over budget or answers badly"
