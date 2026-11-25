# Auth: lessons

Module rules learned from known traps in this stack. Cross-module rules are in `.claude/skills/_LESSONS.md` (L-GLOBAL-18 and L-GLOBAL-19 cover token hashing and enumeration).

- **L-AUTH-01** An unknown email at sign-in still verifies a dummy argon2 hash made at startup with the current parameters. *Prevents:* fast "no such user" answers that reveal which emails have accounts. *Test:* J-AUTH-02
- **L-AUTH-02** Session, verify and reset tokens are stored only as SHA-256 and looked up by hash. *Prevents:* a database leak or backup becoming a way to sign in or reset passwords. *Test:* J-AUTH-02
- **L-AUTH-03** One-time tokens are consumed with one `findOneAndDelete` filtered on hash, purpose and `expires_at > now`. *Prevents:* a double click or a race using the same link twice, and expired links working until the TTL monitor runs. *Test:* J-AUTH-05
- **L-AUTH-04** Links carry tokens in the fragment (`#token=`), and the page removes it from the address bar after reading it. *Prevents:* tokens in Caddy access logs, browser history and `Referer`. *Test:* MISSING (e2e check of the request log)
- **L-AUTH-05** Clearing the cookie uses the same name, `Path`, `Secure` and `SameSite` as setting it, from one helper. *Prevents:* sign-out that leaves the cookie in the browser because `clearCookie` options differ. *Test:* J-AUTH-02
- **L-AUTH-06** The `__Host-` prefix is used only when `APP_ORIGIN` is https, with `Secure`, `Path=/` and no `Domain`; plain `http://localhost` uses `barz_session`. *Prevents:* the browser silently refusing a `__Host-` cookie and every sign-in looking broken. *Test:* J-AUTH-11
- **L-AUTH-07** Email-keyed limits read the email from the Zod-parsed body, never `req.body.email` in a key generator, and key on its SHA-256. *Prevents:* an object-valued email crashing the limiter or dodging it, and plain emails stored in `rate_limits`. *Test:* J-AUTH-12
- **L-AUTH-08** The sign-up insert catches the duplicate-key error (E11000) and continues down the existing-email path. *Prevents:* a 500 and an enumeration signal when two sign-ups race. *Test:* J-AUTH-01
- **L-AUTH-09** `skipSuccessfulRequests` decrements the count after the response, so the rate-limit store implements `decrement`. *Prevents:* successful sign-ins counted as failures and a whole lab locked out. *Test:* J-AUTH-03
- **L-AUTH-10** Passwords are NFKC-normalised before both hashing and verifying, and never trimmed. *Prevents:* a password typed on another keyboard (composed versus decomposed characters) failing, and a trailing space silently dropped. *Test:* MISSING (password policy unit test)
- **L-AUTH-11** `argon2.needsRehash` runs after a successful verify and the hash is replaced with the current parameters. *Prevents:* old, weaker hashes living forever after the parameters change. *Test:* MISSING (passwords unit test)
- **L-AUTH-12** The session touch is a conditional update (`last_used_at < now − 1 h`), never a write per request. *Prevents:* a database write on every API call, including file range requests. *Test:* J-AUTH-10
- **L-AUTH-13** The `delete_account` job runs 15 minutes after the request and defers while the user has a running job. *Prevents:* an in-flight upload or render writing records and files after the cascade removed everything. *Test:* J-AUTH-09
- **L-AUTH-14** Device labels come from `bowser`, not `ua-parser-js` 2.x, which is AGPL-3.0. *Prevents:* an AGPL dependency in the server. *Test:* MISSING (licence check in CI)
