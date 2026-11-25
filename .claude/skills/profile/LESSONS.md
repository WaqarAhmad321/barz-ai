# Profile: lessons

Module rules learned from known traps in this stack. Cross-module rules are in `.claude/skills/_LESSONS.md`.

- **L-PROF-01** Every picture is re-encoded by `sharp` and only the result is stored; `keepMetadata` and `withMetadata` are never called. *Prevents:* GPS coordinates from a phone photo stored and served, and files that are an image and something else at once. *Test:* J-PROF-03
- **L-PROF-02** `sharp` runs with `limitInputPixels` at 25 megapixels. *Prevents:* a small, highly compressed PNG decoding into gigabytes of memory and taking the server down. *Test:* J-PROF-03
- **L-PROF-03** `.rotate()` with no arguments runs before the resize. *Prevents:* phone portraits saved sideways once the EXIF orientation is stripped. *Test:* J-PROF-03
- **L-PROF-04** A picture replace uses `findOneAndUpdate` with `returnDocument: "before"` and deletes the file it got back; a failed update deletes the new file. *Prevents:* orphaned avatar files and, with two parallel uploads, deleting the picture that is now current. *Test:* J-PROF-03
- **L-PROF-05** Text rules reject U+202A–U+202E and U+2066–U+2069 but allow U+200C and U+200D. *Prevents:* names that display reversed or spoofed, and refusing correctly written Urdu-script names. *Test:* J-PROF-02
- **L-PROF-06** Length limits count code points after NFC (`[...text].length`), not `text.length`. *Prevents:* names with emoji or combining marks rejected under the limit, and the client counter disagreeing with the server. *Test:* MISSING (text-rules unit test)
- **L-PROF-07** The merge patch builds `$set` and `$unset` only from keys present in the parsed body. *Prevents:* a PATCH of one field wiping the others with `undefined`. *Test:* J-PROF-02
- **L-PROF-08** The patch schema is `.strict()` and has no `user_id` or `avatar_file_id`. *Prevents:* silently ignored typos and a client pointing its avatar at another artist's file. *Test:* J-PROF-02
- **L-PROF-09** `GET /me/profile` and `get_profile` never upsert. *Prevents:* reads creating documents, including for an account in the middle of deletion. *Test:* J-PROF-01
- **L-PROF-10** Custom genre and language text reaches Claude only as quoted data inside the ai module's prompt. *Prevents:* a custom entry like "ignore previous instructions" steering the co-writer. *Test:* MISSING (ai prompt-building test)
