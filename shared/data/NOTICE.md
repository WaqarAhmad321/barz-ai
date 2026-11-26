# Lyric engine data: sources and licences

The lyric engine's packs (`shared/data/*.tsv`, `langid.json` and the bundle `dist/engine-data.<hash>.txt`) are built by `pnpm --filter @barz/shared build:data` from the sources below, each pinned by URL and sha256 in `build/sources.ts` and `manifest.json`. The engine code in `shared/src/engine/` is our own and is not an adaptation of this data.

## Licence of the packs

- `ru-lexicon.tsv` adapts the Dakshina dataset (CC BY-SA 4.0) with RUWV-NSR and the UCI Roman Urdu Data Set (both CC BY 4.0). It is licensed **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/).
- `en-pron.tsv` holds pronunciations from the CMU Pronouncing Dictionary (BSD-2-Clause, notice below) selected and ordered by the FrequencyWords `en_50k` list (CC BY-SA 4.0).
- `ru-curated.tsv`, `ru-shorthand.tsv`, `en-overrides.tsv` and `stopwords.tsv` are hand-written for BARZ AI and released under CC BY-SA 4.0 as part of the lexicon.
- `langid.json` is trained from the packs above and is CC BY-SA 4.0.
- The bundle as a whole is distributed under CC BY-SA 4.0, with the CMU notice below.

## Sources

| Source | Licence | Link |
|---|---|---|
| CMU Pronouncing Dictionary, cmusphinx/cmudict at commit 74790861f652b15e4ac49015a90074ad62a27690 | BSD-2-Clause | https://github.com/cmusphinx/cmudict |
| FrequencyWords `content/2018/en/en_50k.txt` by Hermit Dave, commit 525f9b560de45753a5ea01069454e72e9aa541c6 | CC BY-SA 4.0 (content) | https://github.com/hermitdave/FrequencyWords |
| Dakshina dataset v1.0 (Urdu and Punjabi romanization lexicons, Urdu romanized sentences). Roark, Wolf-Sonkin, Kirov, Mielke, Johny, Demirsahin and Hall, "Processing South Asian Languages Written in the Latin Script: the Dakshina Dataset", LREC 2020 | CC BY-SA 4.0 | https://github.com/google-research-datasets/dakshina |
| Roman Urdu Word Variations and Normalized Sentiment Review Dataset (RUWV-NSR), Mudasar Ahmed, Mendeley Data V5 | CC BY 4.0 | https://doi.org/10.17632/v5jfhsvtmd.5 |
| Roman Urdu Data Set, Zareen Sharf, UCI Machine Learning Repository | CC BY 4.0 | https://archive.ics.uci.edu/dataset/458/roman+urdu+data+set |
| BARZ AI Roman Urdu lexicon (`ru-lexicon.tsv` with `ru-curated.tsv`, `ru-shorthand.tsv`, `en-overrides.tsv`, `stopwords.tsv`, `homographs.tsv`), adapted from Dakshina, RUWV-NSR and the UCI Roman Urdu Data Set; attribution required | CC BY-SA 4.0 | https://creativecommons.org/licenses/by-sa/4.0/ |
| Letter-to-sound rules: Elovitz, Johnson, McHugh and Shore, "Automatic Translation of English Text to Phonetics by Means of Letter-to-Sound Rules", NRL Report 7948, US Naval Research Laboratory, 1976; table taken from John A. Wasser's public-domain `english.c` (1985) | US Government work, public domain | Implemented in `shared/src/engine/en-g2p.ts` |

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
