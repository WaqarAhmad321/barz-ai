import type { Phone } from "./phones.js";

const NRL_TO_PHONES = {
  IY: ["II"],
  IH: ["I"],
  EY: ["E"],
  EH: ["AE"],
  AE: ["AE"],
  AA: ["AA"],
  AO: ["AU"],
  OW: ["O"],
  UH: ["U"],
  UW: ["UU"],
  ER: ["A", "R"],
  AX: ["A"],
  AH: ["A"],
  AY: ["AY"],
  AW: ["AW"],
  OY: ["OY"],
  P: ["P"],
  B: ["B"],
  T: ["T"],
  D: ["D"],
  K: ["K"],
  G: ["G"],
  F: ["F"],
  V: ["V"],
  TH: ["TH"],
  DH: ["DH"],
  S: ["S"],
  Z: ["Z"],
  SH: ["SH"],
  ZH: ["ZH"],
  HH: ["H"],
  CH: ["CH"],
  JH: ["JH"],
  M: ["M"],
  N: ["N"],
  NG: ["NG"],
  L: ["L"],
  R: ["R"],
  W: ["V"],
  WH: ["V"],
  Y: ["Y"],
} as const satisfies Readonly<Record<string, readonly Phone[]>>;

type NrlPhoneme = keyof typeof NRL_TO_PHONES;

type Letter =
  | "A"
  | "B"
  | "C"
  | "D"
  | "E"
  | "F"
  | "G"
  | "H"
  | "I"
  | "J"
  | "K"
  | "L"
  | "M"
  | "N"
  | "O"
  | "P"
  | "Q"
  | "R"
  | "S"
  | "T"
  | "U"
  | "V"
  | "W"
  | "X"
  | "Y"
  | "Z";

interface NrlRule {
  readonly left: string;
  readonly match: string;
  readonly right: string;
  readonly out: readonly NrlPhoneme[];
}

type Direction = 1 | -1;

const LEFTWARD: Direction = -1;
const RIGHTWARD: Direction = 1;
const WORD_BOUNDARY = " ";
const VOWEL_LETTERS = "AEIOU";
const VOICED_CONSONANTS = "BDVGJLMNRWZ";
const FRONT_VOWELS = "EIY";
const E_OR_I = "EI";
const SUFFIXES = ["ELY", "ING", "ER", "ES", "ED", "E"] as const;
const SIBILANTS = ["CH", "SH", "S", "C", "G", "Z", "X", "J"] as const;
const LONG_U_CONSONANTS = ["TH", "CH", "SH", "T", "S", "R", "D", "L", "Z", "N", "J"] as const;

// Elovitz, Johnson, McHugh and Shore, "Automatic Translation of English Text to Phonetics by Means
// of Letter-to-Sound Rules", NRL Report 7948 (1976); US Government work in the public domain.
const NRL_RULES: Readonly<Record<Letter, readonly NrlRule[]>> = {
  A: [
    { left: "", match: "A", right: " ", out: ["AX"] },
    { left: " ", match: "ARE", right: " ", out: ["AA", "R"] },
    { left: " ", match: "AR", right: "O", out: ["AX", "R"] },
    { left: "", match: "AR", right: "#", out: ["EH", "R"] },
    { left: "^", match: "AS", right: "#", out: ["EY", "S"] },
    { left: "", match: "A", right: "WA", out: ["AX"] },
    { left: "", match: "AW", right: "", out: ["AO"] },
    { left: " :", match: "ANY", right: "", out: ["EH", "N", "IY"] },
    { left: "", match: "A", right: "^+#", out: ["EY"] },
    { left: "#:", match: "ALLY", right: "", out: ["AX", "L", "IY"] },
    { left: " ", match: "AL", right: "#", out: ["AX", "L"] },
    { left: "", match: "AGAIN", right: "", out: ["AX", "G", "EH", "N"] },
    { left: "#:", match: "AG", right: "E", out: ["IH", "JH"] },
    { left: "", match: "A", right: "^+:#", out: ["AE"] },
    { left: " :", match: "A", right: "^+ ", out: ["EY"] },
    { left: "", match: "A", right: "^%", out: ["EY"] },
    { left: " ", match: "ARR", right: "", out: ["AX", "R"] },
    { left: "", match: "ARR", right: "", out: ["AE", "R"] },
    { left: " :", match: "AR", right: " ", out: ["AA", "R"] },
    { left: "", match: "AR", right: " ", out: ["ER"] },
    { left: "", match: "AR", right: "", out: ["AA", "R"] },
    { left: "", match: "AIR", right: "", out: ["EH", "R"] },
    { left: "", match: "AI", right: "", out: ["EY"] },
    { left: "", match: "AY", right: "", out: ["EY"] },
    { left: "", match: "AU", right: "", out: ["AO"] },
    { left: "#:", match: "AL", right: " ", out: ["AX", "L"] },
    { left: "#:", match: "ALS", right: " ", out: ["AX", "L", "Z"] },
    { left: "", match: "ALK", right: "", out: ["AO", "K"] },
    { left: "", match: "AL", right: "^", out: ["AO", "L"] },
    { left: " :", match: "ABLE", right: "", out: ["EY", "B", "AX", "L"] },
    { left: "", match: "ABLE", right: "", out: ["AX", "B", "AX", "L"] },
    { left: "", match: "ANG", right: "+", out: ["EY", "N", "JH"] },
    { left: "", match: "A", right: "", out: ["AE"] },
  ],
  B: [
    { left: " ", match: "BE", right: "^#", out: ["B", "IH"] },
    { left: "", match: "BEING", right: "", out: ["B", "IY", "IH", "NG"] },
    { left: " ", match: "BOTH", right: " ", out: ["B", "OW", "TH"] },
    { left: " ", match: "BUS", right: "#", out: ["B", "IH", "Z"] },
    { left: "", match: "BUIL", right: "", out: ["B", "IH", "L"] },
    { left: "", match: "B", right: "", out: ["B"] },
  ],
  C: [
    { left: " ", match: "CH", right: "^", out: ["K"] },
    { left: "^E", match: "CH", right: "", out: ["K"] },
    { left: "", match: "CH", right: "", out: ["CH"] },
    { left: " S", match: "CI", right: "#", out: ["S", "AY"] },
    { left: "", match: "CI", right: "A", out: ["SH"] },
    { left: "", match: "CI", right: "O", out: ["SH"] },
    { left: "", match: "CI", right: "EN", out: ["SH"] },
    { left: "", match: "C", right: "+", out: ["S"] },
    { left: "", match: "CK", right: "", out: ["K"] },
    { left: "", match: "COM", right: "%", out: ["K", "AH", "M"] },
    { left: "", match: "C", right: "", out: ["K"] },
  ],
  D: [
    { left: "#:", match: "DED", right: " ", out: ["D", "IH", "D"] },
    { left: ".E", match: "D", right: " ", out: ["D"] },
    { left: "#:^E", match: "D", right: " ", out: ["T"] },
    { left: " ", match: "DE", right: "^#", out: ["D", "IH"] },
    { left: " ", match: "DO", right: " ", out: ["D", "UW"] },
    { left: " ", match: "DOES", right: "", out: ["D", "AH", "Z"] },
    { left: " ", match: "DOING", right: "", out: ["D", "UW", "IH", "NG"] },
    { left: " ", match: "DOW", right: "", out: ["D", "AW"] },
    { left: "", match: "DU", right: "A", out: ["JH", "UW"] },
    { left: "", match: "D", right: "", out: ["D"] },
  ],
  E: [
    { left: "#:", match: "E", right: " ", out: [] },
    { left: " :", match: "E", right: " ", out: ["IY"] },
    { left: "#", match: "ED", right: " ", out: ["D"] },
    { left: "#:", match: "E", right: "D ", out: [] },
    { left: "", match: "EV", right: "ER", out: ["EH", "V"] },
    { left: "", match: "E", right: "^%", out: ["IY"] },
    { left: "", match: "ERI", right: "#", out: ["IY", "R", "IY"] },
    { left: "", match: "ERI", right: "", out: ["EH", "R", "IH"] },
    { left: "#:", match: "ER", right: "#", out: ["ER"] },
    { left: "", match: "ER", right: "#", out: ["EH", "R"] },
    { left: "", match: "ER", right: "", out: ["ER"] },
    { left: " ", match: "EVEN", right: "", out: ["IY", "V", "EH", "N"] },
    { left: "#:", match: "E", right: "W", out: [] },
    { left: "@", match: "EW", right: "", out: ["UW"] },
    { left: "", match: "EW", right: "", out: ["Y", "UW"] },
    { left: "", match: "E", right: "O", out: ["IY"] },
    { left: "#:&", match: "ES", right: " ", out: ["IH", "Z"] },
    { left: "#:", match: "E", right: "S ", out: [] },
    { left: "#:", match: "ELY", right: " ", out: ["L", "IY"] },
    { left: "#:", match: "EMENT", right: "", out: ["M", "EH", "N", "T"] },
    { left: "", match: "EFUL", right: "", out: ["F", "UH", "L"] },
    { left: "", match: "EE", right: "", out: ["IY"] },
    { left: "", match: "EARN", right: "", out: ["ER", "N"] },
    { left: " ", match: "EAR", right: "^", out: ["ER"] },
    { left: "", match: "EAD", right: "", out: ["EH", "D"] },
    { left: "#:", match: "EA", right: " ", out: ["IY", "AX"] },
    { left: "", match: "EA", right: "SU", out: ["EH"] },
    { left: "", match: "EA", right: "", out: ["IY"] },
    { left: "", match: "EIGH", right: "", out: ["EY"] },
    { left: "", match: "EI", right: "", out: ["IY"] },
    { left: " ", match: "EYE", right: "", out: ["AY"] },
    { left: "", match: "EY", right: "", out: ["IY"] },
    { left: "", match: "EU", right: "", out: ["Y", "UW"] },
    { left: "", match: "E", right: "", out: ["EH"] },
  ],
  F: [
    { left: "", match: "FUL", right: "", out: ["F", "UH", "L"] },
    { left: "", match: "F", right: "", out: ["F"] },
  ],
  G: [
    { left: "", match: "GIV", right: "", out: ["G", "IH", "V"] },
    { left: " ", match: "G", right: "I^", out: ["G"] },
    { left: "", match: "GE", right: "T", out: ["G", "EH"] },
    { left: "SU", match: "GGES", right: "", out: ["G", "JH", "EH", "S"] },
    { left: "", match: "GG", right: "", out: ["G"] },
    { left: " B#", match: "G", right: "", out: ["G"] },
    { left: "", match: "G", right: "+", out: ["JH"] },
    { left: "", match: "GREAT", right: "", out: ["G", "R", "EY", "T"] },
    { left: "#", match: "GH", right: "", out: [] },
    { left: "", match: "G", right: "", out: ["G"] },
  ],
  H: [
    { left: " ", match: "HAV", right: "", out: ["HH", "AE", "V"] },
    { left: " ", match: "HERE", right: "", out: ["HH", "IY", "R"] },
    { left: " ", match: "HOUR", right: "", out: ["AW", "ER"] },
    { left: "", match: "HOW", right: "", out: ["HH", "AW"] },
    { left: "", match: "H", right: "#", out: ["HH"] },
    { left: "", match: "H", right: "", out: [] },
  ],
  I: [
    { left: " ", match: "IN", right: "", out: ["IH", "N"] },
    { left: " ", match: "I", right: " ", out: ["AY"] },
    { left: "", match: "IN", right: "D", out: ["AY", "N"] },
    { left: "", match: "IER", right: "", out: ["IY", "ER"] },
    { left: "#:R", match: "IED", right: "", out: ["IY", "D"] },
    { left: "", match: "IED", right: " ", out: ["AY", "D"] },
    { left: "", match: "IEN", right: "", out: ["IY", "EH", "N"] },
    { left: "", match: "IE", right: "T", out: ["AY", "EH"] },
    { left: " :", match: "I", right: "%", out: ["AY"] },
    { left: "", match: "I", right: "%", out: ["IY"] },
    { left: "", match: "IE", right: "", out: ["IY"] },
    { left: "", match: "I", right: "^+:#", out: ["IH"] },
    { left: "", match: "IR", right: "#", out: ["AY", "R"] },
    { left: "", match: "IZ", right: "%", out: ["AY", "Z"] },
    { left: "", match: "IS", right: "%", out: ["AY", "Z"] },
    { left: "", match: "I", right: "D%", out: ["AY"] },
    { left: "+^", match: "I", right: "^+", out: ["IH"] },
    { left: "", match: "I", right: "T%", out: ["AY"] },
    { left: "#:^", match: "I", right: "^+", out: ["IH"] },
    { left: "", match: "I", right: "^+", out: ["AY"] },
    { left: "", match: "IR", right: "", out: ["ER"] },
    { left: "", match: "IGH", right: "", out: ["AY"] },
    { left: "", match: "ILD", right: "", out: ["AY", "L", "D"] },
    { left: "", match: "IGN", right: " ", out: ["AY", "N"] },
    { left: "", match: "IGN", right: "^", out: ["AY", "N"] },
    { left: "", match: "IGN", right: "%", out: ["AY", "N"] },
    { left: "", match: "IQUE", right: "", out: ["IY", "K"] },
    { left: "", match: "I", right: "", out: ["IH"] },
  ],
  J: [{ left: "", match: "J", right: "", out: ["JH"] }],
  K: [
    { left: " ", match: "K", right: "N", out: [] },
    { left: "", match: "K", right: "", out: ["K"] },
  ],
  L: [
    { left: "", match: "LO", right: "C#", out: ["L", "OW"] },
    { left: "L", match: "L", right: "", out: [] },
    { left: "#:^", match: "L", right: "%", out: ["AX", "L"] },
    { left: "", match: "LEAD", right: "", out: ["L", "IY", "D"] },
    { left: "", match: "L", right: "", out: ["L"] },
  ],
  M: [
    { left: "", match: "MOV", right: "", out: ["M", "UW", "V"] },
    { left: "", match: "M", right: "", out: ["M"] },
  ],
  N: [
    { left: "E", match: "NG", right: "+", out: ["N", "JH"] },
    { left: "", match: "NG", right: "R", out: ["NG", "G"] },
    { left: "", match: "NG", right: "#", out: ["NG", "G"] },
    { left: "", match: "NGL", right: "%", out: ["NG", "G", "AX", "L"] },
    { left: "", match: "NG", right: "", out: ["NG"] },
    { left: "", match: "NK", right: "", out: ["NG", "K"] },
    { left: " ", match: "NOW", right: " ", out: ["N", "AW"] },
    { left: "", match: "N", right: "", out: ["N"] },
  ],
  O: [
    { left: "", match: "OF", right: " ", out: ["AX", "V"] },
    { left: "", match: "OROUGH", right: "", out: ["ER", "OW"] },
    { left: "#:", match: "OR", right: " ", out: ["ER"] },
    { left: "#:", match: "ORS", right: " ", out: ["ER", "Z"] },
    { left: "", match: "OR", right: "", out: ["AO", "R"] },
    { left: " ", match: "ONE", right: "", out: ["W", "AH", "N"] },
    { left: "", match: "OW", right: "", out: ["OW"] },
    { left: " ", match: "OVER", right: "", out: ["OW", "V", "ER"] },
    { left: "", match: "OV", right: "", out: ["AH", "V"] },
    { left: "", match: "O", right: "^%", out: ["OW"] },
    { left: "", match: "O", right: "^EN", out: ["OW"] },
    { left: "", match: "O", right: "^I#", out: ["OW"] },
    { left: "", match: "OL", right: "D", out: ["OW", "L"] },
    { left: "", match: "OUGHT", right: "", out: ["AO", "T"] },
    { left: "", match: "OUGH", right: "", out: ["AH", "F"] },
    { left: " ", match: "OU", right: "", out: ["AW"] },
    { left: "H", match: "OU", right: "S#", out: ["AW"] },
    { left: "", match: "OUS", right: "", out: ["AX", "S"] },
    { left: "", match: "OUR", right: "", out: ["AO", "R"] },
    { left: "", match: "OULD", right: "", out: ["UH", "D"] },
    { left: "^", match: "OU", right: "^L", out: ["AH"] },
    { left: "", match: "OUP", right: "", out: ["UW", "P"] },
    { left: "", match: "OU", right: "", out: ["AW"] },
    { left: "", match: "OY", right: "", out: ["OY"] },
    { left: "", match: "OING", right: "", out: ["OW", "IH", "NG"] },
    { left: "", match: "OI", right: "", out: ["OY"] },
    { left: "", match: "OOR", right: "", out: ["AO", "R"] },
    { left: "", match: "OOK", right: "", out: ["UH", "K"] },
    { left: "", match: "OOD", right: "", out: ["UH", "D"] },
    { left: "", match: "OO", right: "", out: ["UW"] },
    { left: "", match: "O", right: "E", out: ["OW"] },
    { left: "", match: "O", right: " ", out: ["OW"] },
    { left: "", match: "OA", right: "", out: ["OW"] },
    { left: " ", match: "ONLY", right: "", out: ["OW", "N", "L", "IY"] },
    { left: " ", match: "ONCE", right: "", out: ["W", "AH", "N", "S"] },
    { left: "C", match: "O", right: "N", out: ["AA"] },
    { left: "", match: "O", right: "NG", out: ["AO"] },
    { left: " :^", match: "O", right: "N", out: ["AH"] },
    { left: "I", match: "ON", right: "", out: ["AX", "N"] },
    { left: "#:", match: "ON", right: " ", out: ["AX", "N"] },
    { left: "#^", match: "ON", right: "", out: ["AX", "N"] },
    { left: "", match: "O", right: "ST ", out: ["OW"] },
    { left: "", match: "OF", right: "^", out: ["AO", "F"] },
    { left: "", match: "OTHER", right: "", out: ["AH", "DH", "ER"] },
    { left: "", match: "OSS", right: " ", out: ["AO", "S"] },
    { left: "#:^", match: "OM", right: "", out: ["AH", "M"] },
    { left: "", match: "O", right: "", out: ["AA"] },
  ],
  P: [
    { left: "", match: "PH", right: "", out: ["F"] },
    { left: "", match: "PEOP", right: "", out: ["P", "IY", "P"] },
    { left: "", match: "POW", right: "", out: ["P", "AW"] },
    { left: "", match: "PUT", right: " ", out: ["P", "UH", "T"] },
    { left: "", match: "P", right: "", out: ["P"] },
  ],
  Q: [
    { left: "", match: "QUAR", right: "", out: ["K", "W", "AO", "R"] },
    { left: "", match: "QU", right: "", out: ["K", "W"] },
    { left: "", match: "Q", right: "", out: ["K"] },
  ],
  R: [
    { left: " ", match: "RE", right: "^#", out: ["R", "IY"] },
    { left: "", match: "R", right: "", out: ["R"] },
  ],
  S: [
    { left: "", match: "SH", right: "", out: ["SH"] },
    { left: "#", match: "SION", right: "", out: ["ZH", "AX", "N"] },
    { left: "", match: "SOME", right: "", out: ["S", "AH", "M"] },
    { left: "#", match: "SUR", right: "#", out: ["ZH", "ER"] },
    { left: "", match: "SUR", right: "#", out: ["SH", "ER"] },
    { left: "#", match: "SU", right: "#", out: ["ZH", "UW"] },
    { left: "#", match: "SSU", right: "#", out: ["SH", "UW"] },
    { left: "#", match: "SED", right: " ", out: ["Z", "D"] },
    { left: "#", match: "S", right: "#", out: ["Z"] },
    { left: "", match: "SAID", right: "", out: ["S", "EH", "D"] },
    { left: "^", match: "SION", right: "", out: ["SH", "AX", "N"] },
    { left: "", match: "S", right: "S", out: [] },
    { left: ".", match: "S", right: " ", out: ["Z"] },
    { left: "#:.E", match: "S", right: " ", out: ["Z"] },
    { left: "#:^##", match: "S", right: " ", out: ["Z"] },
    { left: "#:^#", match: "S", right: " ", out: ["S"] },
    { left: "U", match: "S", right: " ", out: ["S"] },
    { left: " :#", match: "S", right: " ", out: ["Z"] },
    { left: " ", match: "SCH", right: "", out: ["S", "K"] },
    { left: "", match: "S", right: "C+", out: [] },
    { left: "#", match: "SM", right: "", out: ["Z", "M"] },
    { left: "", match: "S", right: "", out: ["S"] },
  ],
  T: [
    { left: " ", match: "THE", right: " ", out: ["DH", "AX"] },
    { left: "", match: "TO", right: " ", out: ["T", "UW"] },
    { left: "", match: "THAT", right: " ", out: ["DH", "AE", "T"] },
    { left: " ", match: "THIS", right: " ", out: ["DH", "IH", "S"] },
    { left: " ", match: "THEY", right: "", out: ["DH", "EY"] },
    { left: " ", match: "THERE", right: "", out: ["DH", "EH", "R"] },
    { left: "", match: "THER", right: "", out: ["DH", "ER"] },
    { left: "", match: "THEIR", right: "", out: ["DH", "EH", "R"] },
    { left: " ", match: "THAN", right: " ", out: ["DH", "AE", "N"] },
    { left: " ", match: "THEM", right: " ", out: ["DH", "EH", "M"] },
    { left: "", match: "THESE", right: " ", out: ["DH", "IY", "Z"] },
    { left: " ", match: "THEN", right: "", out: ["DH", "EH", "N"] },
    { left: "", match: "THROUGH", right: "", out: ["TH", "R", "UW"] },
    { left: "", match: "THOSE", right: "", out: ["DH", "OW", "Z"] },
    { left: "", match: "THOUGH", right: " ", out: ["DH", "OW"] },
    { left: " ", match: "THUS", right: "", out: ["DH", "AH", "S"] },
    { left: "", match: "TH", right: "", out: ["TH"] },
    { left: "#:", match: "TED", right: " ", out: ["T", "IH", "D"] },
    { left: "S", match: "TI", right: "#N", out: ["CH"] },
    { left: "", match: "TI", right: "O", out: ["SH"] },
    { left: "", match: "TI", right: "A", out: ["SH"] },
    { left: "", match: "TIEN", right: "", out: ["SH", "AX", "N"] },
    { left: "", match: "TUR", right: "#", out: ["CH", "ER"] },
    { left: "", match: "TU", right: "A", out: ["CH", "UW"] },
    { left: " ", match: "TWO", right: "", out: ["T", "UW"] },
    { left: "", match: "T", right: "", out: ["T"] },
  ],
  U: [
    { left: " ", match: "UN", right: "I", out: ["Y", "UW", "N"] },
    { left: " ", match: "UN", right: "", out: ["AH", "N"] },
    { left: " ", match: "UPON", right: "", out: ["AX", "P", "AO", "N"] },
    { left: "@", match: "UR", right: "#", out: ["UH", "R"] },
    { left: "", match: "UR", right: "#", out: ["Y", "UH", "R"] },
    { left: "", match: "UR", right: "", out: ["ER"] },
    { left: "", match: "U", right: "^ ", out: ["AH"] },
    { left: "", match: "U", right: "^^", out: ["AH"] },
    { left: "", match: "UY", right: "", out: ["AY"] },
    { left: " G", match: "U", right: "#", out: [] },
    { left: "G", match: "U", right: "%", out: [] },
    { left: "G", match: "U", right: "#", out: ["W"] },
    { left: "#N", match: "U", right: "", out: ["Y", "UW"] },
    { left: "@", match: "U", right: "", out: ["UW"] },
    { left: "", match: "U", right: "", out: ["Y", "UW"] },
  ],
  V: [
    { left: "", match: "VIEW", right: "", out: ["V", "Y", "UW"] },
    { left: "", match: "V", right: "", out: ["V"] },
  ],
  W: [
    { left: " ", match: "WERE", right: "", out: ["W", "ER"] },
    { left: "", match: "WA", right: "S", out: ["W", "AA"] },
    { left: "", match: "WA", right: "T", out: ["W", "AA"] },
    { left: "", match: "WHERE", right: "", out: ["WH", "EH", "R"] },
    { left: "", match: "WHAT", right: "", out: ["WH", "AA", "T"] },
    { left: "", match: "WHOL", right: "", out: ["HH", "OW", "L"] },
    { left: "", match: "WHO", right: "", out: ["HH", "UW"] },
    { left: "", match: "WH", right: "", out: ["WH"] },
    { left: "", match: "WAR", right: "", out: ["W", "AO", "R"] },
    { left: "", match: "WOR", right: "^", out: ["W", "ER"] },
    { left: "", match: "WR", right: "", out: ["R"] },
    { left: "", match: "W", right: "", out: ["W"] },
  ],
  X: [{ left: "", match: "X", right: "", out: ["K", "S"] }],
  Y: [
    { left: "", match: "YOUNG", right: "", out: ["Y", "AH", "NG"] },
    { left: " ", match: "YOU", right: "", out: ["Y", "UW"] },
    { left: " ", match: "YES", right: "", out: ["Y", "EH", "S"] },
    { left: " ", match: "Y", right: "", out: ["Y"] },
    { left: "#:^", match: "Y", right: " ", out: ["IY"] },
    { left: "#:^", match: "Y", right: "I", out: ["IY"] },
    { left: " :", match: "Y", right: " ", out: ["AY"] },
    { left: " :", match: "Y", right: "#", out: ["AY"] },
    { left: " :", match: "Y", right: "^+:#", out: ["IH"] },
    { left: " :", match: "Y", right: "^#", out: ["AY"] },
    { left: "", match: "Y", right: "", out: ["IH"] },
  ],
  Z: [{ left: "", match: "Z", right: "", out: ["Z"] }],
};

function isLetter(char: string): char is Letter {
  return char.length === 1 && char >= "A" && char <= "Z";
}

function isVowelLetter(char: string): boolean {
  return char.length === 1 && VOWEL_LETTERS.includes(char);
}

function isConsonantLetter(char: string): boolean {
  return isLetter(char) && !isVowelLetter(char);
}

function isOneOf(char: string, letters: string): boolean {
  return char.length === 1 && letters.includes(char);
}

function spanFrom(text: string, position: number, length: number, direction: Direction): string {
  const from = direction === RIGHTWARD ? position : position - length + 1;
  return from < 0 ? "" : text.slice(from, from + length);
}

function skipWhile(
  isWanted: (char: string) => boolean,
  text: string,
  position: number,
  direction: Direction,
): number {
  let cursor = position;
  while (isWanted(text.charAt(cursor))) cursor += direction;
  return cursor;
}

function skipOneOrMore(
  isWanted: (char: string) => boolean,
  text: string,
  position: number,
  direction: Direction,
): number | null {
  return isWanted(text.charAt(position)) ? skipWhile(isWanted, text, position, direction) : null;
}

function skipAnyOf(
  sequences: readonly string[],
  text: string,
  position: number,
  direction: Direction,
): number | null {
  for (const sequence of sequences) {
    if (spanFrom(text, position, sequence.length, direction) === sequence) {
      return position + direction * sequence.length;
    }
  }
  return null;
}

function skipConsonantBeforeEOrI(
  text: string,
  position: number,
  direction: Direction,
): number | null {
  const pair = spanFrom(text, position, 2, direction);
  return isConsonantLetter(pair.charAt(0)) && isOneOf(pair.charAt(1), E_OR_I)
    ? position + direction * 2
    : null;
}

function skipSymbol(
  symbol: string,
  text: string,
  position: number,
  direction: Direction,
): number | null {
  const char = text.charAt(position);
  switch (symbol) {
    case "#":
      return skipOneOrMore(isVowelLetter, text, position, direction);
    case "*":
      return skipOneOrMore(isConsonantLetter, text, position, direction);
    case ":":
      return skipWhile(isConsonantLetter, text, position, direction);
    case "^":
      return isConsonantLetter(char) ? position + direction : null;
    case ".":
      return isOneOf(char, VOICED_CONSONANTS) ? position + direction : null;
    case "+":
      return isOneOf(char, FRONT_VOWELS) ? position + direction : null;
    case "$":
      return skipConsonantBeforeEOrI(text, position, direction);
    case "%":
      return skipAnyOf(SUFFIXES, text, position, direction);
    case "&":
      return skipAnyOf(SIBILANTS, text, position, direction);
    case "@":
      return skipAnyOf(LONG_U_CONSONANTS, text, position, direction);
    default:
      return char === symbol ? position + direction : null;
  }
}

function contextMatches(
  pattern: string,
  text: string,
  position: number,
  direction: Direction,
): boolean {
  let cursor: number | null = position;
  for (let step = 0; step < pattern.length && cursor !== null; step++) {
    const symbol = pattern.charAt(direction === RIGHTWARD ? step : pattern.length - 1 - step);
    cursor = skipSymbol(symbol, text, cursor, direction);
  }
  return cursor !== null;
}

function ruleApplies(rule: NrlRule, text: string, position: number): boolean {
  return (
    text.startsWith(rule.match, position) &&
    contextMatches(rule.left, text, position - 1, LEFTWARD) &&
    contextMatches(rule.right, text, position + rule.match.length, RIGHTWARD)
  );
}

function findRule(text: string, position: number): NrlRule {
  const letter = text.charAt(position);
  const rule = isLetter(letter)
    ? NRL_RULES[letter].find((candidate) => ruleApplies(candidate, text, position))
    : undefined;
  if (rule === undefined) {
    throw new Error(`No NRL letter-to-sound rule covers "${letter}" in "${text.trim()}".`);
  }
  return rule;
}

function lettersOf(word: string): string {
  return Array.from(word, (char) => char.toUpperCase())
    .filter(isLetter)
    .join("");
}

export function englishLetterToSound(word: string): Phone[] {
  const letters = lettersOf(word);
  if (letters.length === 0) return [];
  const text = WORD_BOUNDARY + letters + WORD_BOUNDARY;
  const phones: Phone[] = [];
  let position = WORD_BOUNDARY.length;
  while (position <= letters.length) {
    const rule = findRule(text, position);
    for (const phoneme of rule.out) phones.push(...NRL_TO_PHONES[phoneme]);
    position += rule.match.length;
  }
  return phones;
}
