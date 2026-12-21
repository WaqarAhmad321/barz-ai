# Stems: lessons

- **L-STEM-01** Allocate fresh output keys on every attempt and delete them, with any file records made, when the attempt fails. *Prevents:* a retried split leaving orphaned stems that count against the quota. *Test:* J-STEM-05
- **L-STEM-02** Never delete `source.file_id` for a take split; it is the take's own original. *Prevents:* deleting a split silently breaking the take it came from. *Test:* J-STEM-04
- **L-STEM-03** Copy the vocal stem into a `take` file for a cleaned take instead of pointing at the stem. *Prevents:* the cleaned take losing its audio when the split is deleted. *Test:* J-STEM-04
- **L-STEM-04** Declare `/stem-splits/from-take` before `/stem-splits/:split_id`. *Prevents:* the id route's 405 catching the from-take POST. *Test:* J-STEM-02
- **L-STEM-05** Browser journeys on the real splitter assert that each stem draws, never which stem is loud: Demucs files the generated voice-like syllables under `other`, leaving `vocals` near silent. *Prevents:* a journey that fails on a correct split of synthetic audio. *Test:* E2E-STEM-01
