export interface SourceFile {
  readonly name: string;
  readonly url: string;
  readonly sha256: string;
}

export interface Source {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly version: string;
  readonly licence: string;
  readonly licence_url: string;
  readonly attribution: string;
  readonly files: readonly SourceFile[];
  readonly licence_check: { readonly url: string; readonly phrase: string };
}

const CMUDICT_COMMIT = "74790861f652b15e4ac49015a90074ad62a27690";
const FREQUENCY_WORDS_COMMIT = "525f9b560de45753a5ea01069454e72e9aa541c6";
const MENDELEY_FILES = "https://data.mendeley.com/public-files/datasets/v5jfhsvtmd/files";

export const CMUDICT: Source = {
  id: "cmudict",
  name: "CMU Pronouncing Dictionary",
  url: "https://github.com/cmusphinx/cmudict",
  version: CMUDICT_COMMIT,
  licence: "BSD-2-Clause",
  licence_url: `https://github.com/cmusphinx/cmudict/blob/${CMUDICT_COMMIT}/LICENSE`,
  attribution: "Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.",
  files: [
    {
      name: "cmudict.dict",
      url: `https://raw.githubusercontent.com/cmusphinx/cmudict/${CMUDICT_COMMIT}/cmudict.dict`,
      sha256: "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22",
    },
    {
      name: "cmudict.LICENSE",
      url: `https://raw.githubusercontent.com/cmusphinx/cmudict/${CMUDICT_COMMIT}/LICENSE`,
      sha256: "bd4ce8e44170a5f9f481310ca85c51de3c4f851a65e679b40e603b143bd3542a",
    },
  ],
  licence_check: {
    url: `https://raw.githubusercontent.com/cmusphinx/cmudict/${CMUDICT_COMMIT}/LICENSE`,
    phrase: "Redistributions in binary form must reproduce the above copyright",
  },
};

export const FREQUENCY_WORDS: Source = {
  id: "frequencywords",
  name: "FrequencyWords en_50k (OpenSubtitles 2018)",
  url: "https://github.com/hermitdave/FrequencyWords",
  version: FREQUENCY_WORDS_COMMIT,
  licence: "CC BY-SA 4.0",
  licence_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  attribution: "Hermit Dave, FrequencyWords, content licensed CC BY-SA 4.0.",
  files: [
    {
      name: "en_50k.txt",
      url: `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQUENCY_WORDS_COMMIT}/content/2018/en/en_50k.txt`,
      sha256: "5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458",
    },
  ],
  licence_check: {
    url: `https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQUENCY_WORDS_COMMIT}/README.md`,
    phrase: "CC-by-sa-4.0",
  },
};

export const DAKSHINA_TAR = {
  url: "https://storage.googleapis.com/gresearch/dakshina/dakshina_dataset_v1.0.tar",
  sha256: "83530bec211893d9df429298f42e63c350c25ad56f9f5172f85edb0575ee5b03",
  prefix: "dakshina_dataset_v1.0/",
} as const;

export const DAKSHINA: Source = {
  id: "dakshina",
  name: "Dakshina dataset v1.0 (Urdu and Punjabi romanization lexicons)",
  url: "https://github.com/google-research-datasets/dakshina",
  version: "1.0",
  licence: "CC BY-SA 4.0",
  licence_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  attribution:
    "Roark, Wolf-Sonkin, Kirov, Mielke, Johny, Demirsahin and Hall, Processing South Asian Languages Written in the Latin Script: the Dakshina Dataset, LREC 2020.",
  files: [
    { name: "ur/lexicons/ur.translit.sampled.train.tsv", url: DAKSHINA_TAR.url, sha256: "41f4f4109e60813f578a70a75b19189acb907e800a862401b7205f6f4a51e7f2" },
    { name: "ur/lexicons/ur.translit.sampled.dev.tsv", url: DAKSHINA_TAR.url, sha256: "5ad67a8f4a2bdecd69c50cdd522880c6b4f5da2e35f5f29930b699bae7eb1f71" },
    { name: "ur/lexicons/ur.translit.sampled.test.tsv", url: DAKSHINA_TAR.url, sha256: "c57a804a5f7bf0e51486c0a8258ec41ed62ebc4612aed741e0f3bff47d703fd8" },
    { name: "pa/lexicons/pa.translit.sampled.train.tsv", url: DAKSHINA_TAR.url, sha256: "5f169b8a0c4823d4efc45d60afc63c9943418e1ba03dba60e904353ab920e104" },
    { name: "pa/lexicons/pa.translit.sampled.dev.tsv", url: DAKSHINA_TAR.url, sha256: "01fa73d8ac9871ca60141b2fd97046d8396d0228e8cfaca79aed8576c3d5b03e" },
    { name: "pa/lexicons/pa.translit.sampled.test.tsv", url: DAKSHINA_TAR.url, sha256: "ae0b5543fa7625d15cbc50b82d595c426e67a979ece3ad297bb2d914b52f2482" },
    { name: "ur/romanized/ur.romanized.rejoined.tsv", url: DAKSHINA_TAR.url, sha256: "018202e0ae75393bafa23fe333ef8060946081d0bb1a56180126df72c3120148" },
    { name: "README.md", url: DAKSHINA_TAR.url, sha256: "c1a017e640c639b3938912c359683d4f3e9c93ddc0cf367d142cf1a1add91335" },
  ],
  licence_check: { url: "dakshina:README.md", phrase: "CC BY-SA 4.0" },
};

export const RUWV_NSR: Source = {
  id: "ruwv-nsr",
  name: "Roman Urdu Word Variations and Normalized Sentiment Review Dataset (RUWV-NSR) v5",
  url: "https://doi.org/10.17632/v5jfhsvtmd.5",
  version: "5",
  licence: "CC BY 4.0",
  licence_url: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "Mudasar Ahmed, RUWV-NSR, Mendeley Data, V5, doi:10.17632/v5jfhsvtmd.5.",
  files: [
    {
      name: "ruwv-words.csv",
      url: `${MENDELEY_FILES}/93e86bce-f01b-4526-866a-74fce80dfe0d/file_downloaded`,
      sha256: "662a6a073401b59591a5f28ac0e8bade26c64e4d38271ed45af92fb1669fcf3e",
    },
    {
      name: "ruwv-reviews.csv",
      url: `${MENDELEY_FILES}/95ae45fe-47eb-423b-b9af-eef1d8985ec0/file_downloaded`,
      sha256: "253895a9518e262dba87d1221d401842cd72315b1d119365dd3882c248d493d8",
    },
  ],
  licence_check: {
    url: "https://data.mendeley.com/public-api/datasets/v5jfhsvtmd?version=5",
    phrase: "Creative Commons Attribution 4.0 International",
  },
};

export const UCI_ROMAN_URDU: Source = {
  id: "uci-roman-urdu",
  name: "Roman Urdu Data Set (UCI Machine Learning Repository)",
  url: "https://archive.ics.uci.edu/dataset/458/roman+urdu+data+set",
  version: "2018",
  licence: "CC BY 4.0",
  licence_url: "https://creativecommons.org/licenses/by/4.0/",
  attribution: "Zareen Sharf, Roman Urdu Data Set, UCI Machine Learning Repository, 2018.",
  files: [
    {
      name: "uci-roman-urdu.zip",
      url: "https://archive.ics.uci.edu/static/public/458/roman+urdu+data+set.zip",
      sha256: "78e7cd1d7b0dc8e960a52c9151fc3114c70a3809111d3421581bbad931a6f5a8",
    },
  ],
  licence_check: {
    url: "https://archive.ics.uci.edu/dataset/458/roman+urdu+data+set",
    phrase: "Creative Commons Attribution 4.0 International",
  },
};

export const SOURCES: readonly Source[] = [CMUDICT, FREQUENCY_WORDS, DAKSHINA, RUWV_NSR, UCI_ROMAN_URDU];
