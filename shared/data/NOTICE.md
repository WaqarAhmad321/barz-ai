# Lyric engine data: sources and licences

The lyric engine's packs (`shared/data/*.tsv`, `langid.json` and the bundle `dist/engine-data.<hash>.txt`) are built by `pnpm --filter @barz/shared build:data` from the sources below. Every downloaded file is pinned by URL and sha256 in `build/sources.ts`, and `manifest.json` repeats each source's files with their hashes next to the sha256 of every pack file. The engine code in `shared/src/engine/` is our own and is not an adaptation of this data.

## Licences

- CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/
- CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- BSD-2-Clause (CMU Pronouncing Dictionary): https://github.com/cmusphinx/cmudict/blob/74790861f652b15e4ac49015a90074ad62a27690/LICENSE, reproduced below.

## Data files

| File | What it holds | Made from | Licence |
|---|---|---|---|
| `en-pron.tsv` | 15,750 English words with pronunciations in the engine's sound set | CMU Pronouncing Dictionary, ordered and selected by FrequencyWords `en_50k` | BSD-2-Clause notice below; selection and order CC BY-SA 4.0 |
| `en-overrides.tsv` | English pronunciations the dictionary lacks or gets wrong for rap | hand-written for BARZ AI | CC BY-SA 4.0 |
| `ru-lexicon.tsv` | about 11,500 Roman Urdu and Punjabi headwords with attested spelling variants | Dakshina, RUWV-NSR and the UCI Roman Urdu Data Set | CC BY-SA 4.0 |
| `ru-curated.tsv` | about 1,900 hand-checked rap, Punjabi, slang and formal words with respellings and variants | hand-written for BARZ AI | CC BY-SA 4.0 |
| `ru-shorthand.tsv` | chat spellings (`bht`, `mjhe`, `he` for hai, `plz`) mapped to the word they stand for | hand-written for BARZ AI | CC BY-SA 4.0 |
| `stopwords.tsv` | Roman Urdu and English function words | hand-written for BARZ AI | CC BY-SA 4.0 |
| `homographs.tsv` | cross-language homographs and sound-alikes with both meanings, for wordplay | hand-written for BARZ AI | CC BY-SA 4.0 |
| `blocklist.tsv` | slurs and sexual insults the rhyme finder never suggests (pending owner review) | hand-written for BARZ AI | CC BY-SA 4.0 |
| `langid.json` | letter-trigram language model | trained from the packs above | CC BY-SA 4.0 |
| `manifest.json` | sha256 of every pack file and every source file, the data version and the source list | generated | CC BY-SA 4.0 |
| `dist/engine-data.<hash>.txt` | the manifest and every pack in one file | generated | CC BY-SA 4.0, with the CMU notice below |

## Sources and what we changed

| Source | Licence | What we changed |
|---|---|---|
| CMU Pronouncing Dictionary, cmusphinx/cmudict at commit 74790861f652b15e4ac49015a90074ad62a27690 (https://github.com/cmusphinx/cmudict) | BSD-2-Clause | Kept the 15,750 most frequent words that fit the size budget, at most two pronunciations each, mapped ARPAbet to our sound set (`W` read as `V`, `ER` as `A` plus `R`), syllabified them, and left out the code where our letter-to-sound rules already give the same reading. |
| FrequencyWords `content/2018/en/en_50k.txt` by Hermit Dave, commit 525f9b560de45753a5ea01069454e72e9aa541c6 (https://github.com/hermitdave/FrequencyWords) | CC BY-SA 4.0 (content) | Used only for word order and selection, and as English weights for the language model; no counts are shipped. |
| Dakshina dataset v1.0 (Urdu and Punjabi romanization lexicons, Urdu romanized sentences). Roark, Wolf-Sonkin, Kirov, Mielke, Johny, Demirsahin and Hall, "Processing South Asian Languages Written in the Latin Script: the Dakshina Dataset", LREC 2020 (https://github.com/google-research-datasets/dakshina) | CC BY-SA 4.0 | Grouped romanizations by Urdu-script word, picked a headword (the spelling people write most among those most annotators gave), kept only variants the spelling rules miss, corrected vowel length, nasal endings and the flap from the Urdu-script form, folded groups whose headword is a curated word into it, and dropped English words. |
| Roman Urdu Word Variations and Normalized Sentiment Review Dataset (RUWV-NSR), Mudasar Ahmed, Mendeley Data V5 (https://doi.org/10.17632/v5jfhsvtmd.5) | CC BY 4.0 | Used its spelling-variant groups as extra variants and new headwords, and its reviews as informal word counts; no review text is shipped. |
| Roman Urdu Data Set, Zareen Sharf, UCI Machine Learning Repository (https://archive.ics.uci.edu/dataset/458/roman+urdu+data+set) | CC BY 4.0 | Used its comments as informal word counts that rank headwords and pick their spelling; no comment text is shipped. |
| BARZ AI Roman Urdu lexicon (`ru-lexicon.tsv` with `ru-curated.tsv`, `ru-shorthand.tsv`, `en-overrides.tsv`, `stopwords.tsv`, `homographs.tsv` and `blocklist.tsv`), adapted from Dakshina, RUWV-NSR and the UCI Roman Urdu Data Set; attribution required (https://creativecommons.org/licenses/by-sa/4.0/) | CC BY-SA 4.0 | Our own work on top of the sources above. |
| Letter-to-sound rules: Elovitz, Johnson, McHugh and Shore, "Automatic Translation of English Text to Phonetics by Means of Letter-to-Sound Rules", NRL Report 7948, US Naval Research Laboratory, 1976; table taken from John A. Wasser's public-domain `english.c` (1985) | US Government work, public domain | Re-implemented in `shared/src/engine/en-g2p.ts` with our sound set; not a data file. |

## CMU Pronouncing Dictionary notice

```
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
