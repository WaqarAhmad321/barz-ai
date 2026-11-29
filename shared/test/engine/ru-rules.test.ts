import { describe, expect, it } from "vitest";
import { pronounce, scoreRhyme, soundKey } from "../../src/engine/index.js";
import { readRespelling, romanUrduRules } from "../../src/engine/ru-rules.js";
import { english, respelled } from "./helpers.js";

const key = (word: string): string => soundKey(word, { lang: "ru" });
const ru = (word: string) => pronounce(word, "ru");

describe("Roman Urdu spelling rules (§7.1), rule path only", () => {
  it.each([
    [
      "R1 aa and word-final a are long",
      [
        ["baat", "bAAt"],
        ["yaar", "yAAr"],
        ["mera", "mE.rAA"],
        ["tha", "tAA"],
        ["kya", "kyAA"],
      ],
    ],
    [
      "R2 a elsewhere is schwa",
      [
        ["kar", "kAr"],
        ["jab", "jAb"],
        ["dard", "dArd"],
      ],
    ],
    [
      "R3 ee, ii, final i are long i",
      [
        ["jeet", "jIIt"],
        ["teri", "tE.rII"],
        ["zindagi", "zIn.dA.gII"],
        ["nahi", "nA.hII"],
      ],
    ],
    [
      "R4 i elsewhere is short",
      [
        ["dil", "dIl"],
        ["kis", "kIs"],
        ["jism", "jIsm"],
      ],
    ],
    [
      "R5 oo, uu, final u are long u",
      [
        ["khoon", "xUUn"],
        ["dhoop", "dUUp"],
        ["tu", "tUU"],
        ["hu", "hUU"],
      ],
    ],
    [
      "R6 u elsewhere is short",
      [
        ["dukh", "dUx"],
        ["sun", "sUn"],
        ["kuch", "kUch"],
      ],
    ],
    [
      "R7 e, ey, ei are long e",
      [
        ["mere", "mE.rE"],
        ["se", "sE"],
        ["dekh", "dEx"],
        ["karey", "kA.rE"],
      ],
    ],
    [
      "R8 ai, ay and a/e before h+consonant are open e",
      [
        ["hai", "hAE"],
        ["hay", "hAE"],
        ["kaisa", "kAE.sAA"],
        ["pehla", "pAEh.lAA"],
        ["pahla", "pAEh.lAA"],
        ["shehar", "shAE.hAr"],
        ["shahar", "shAE.hAr"],
      ],
    ],
    [
      "R9 o is long o",
      [
        ["do", "dO"],
        ["jo", "jO"],
        ["log", "lOg"],
        ["dosti", "dOs.tII"],
      ],
    ],
    [
      "R10 au, aw are open o",
      [
        ["aur", "AUr"],
        ["kaun", "kAUn"],
        ["mausam", "mAU.sAm"],
      ],
    ],
    [
      "R11 other vowel pairs are two syllables",
      [
        ["koi", "kO.II"],
        ["hua", "hU.AA"],
        ["jao", "jAA.O"],
        ["gaye", "gA.E"],
        ["gae", "gA.E"],
        ["kiya", "kI.yAA"],
        ["hui", "hU.II"],
      ],
    ],
    [
      "R13 nasal endings",
      [
        ["main", "mAE~"],
        ["hain", "hAE~"],
        ["mein", "mE~"],
        ["karein", "kA.rE~"],
        ["baaten", "bAA.tE~"],
        ["doston", "dOs.tO~"],
        ["yaaron", "yAA.rO~"],
        ["nahin", "nA.hII~"],
        ["kahin", "kA.hII~"],
        ["hoon", "hUU~"],
        ["hun", "hUU~"],
        ["kyun", "kyUU~"],
        ["yoon", "yUU~"],
      ],
    ],
    [
      "R14 long vowel + n + consonant nasalises; after a short vowel n stays",
      [
        ["saans", "sAA~s"],
        ["aankh", "AA~x"],
        ["rang", "rAng"],
        ["band", "bAnd"],
        ["jung", "jUng"],
      ],
    ],
    [
      "R15 final aan and an keep the n",
      [
        ["jaan", "jAAn"],
        ["aasmaan", "AAs.mAAn"],
        ["kahaan", "kA.hAAn"],
      ],
    ],
    [
      "R16 kh",
      [
        ["khwab", "xAAb"],
        ["khel", "xEl"],
        ["sakht", "sAxt"],
        ["rakh", "rAx"],
      ],
    ],
    [
      "R17 khw keeps the w silent",
      [
        ["khwab", "xAAb"],
        ["khaab", "xAAb"],
        ["khwahish", "xAA.hIsh"],
      ],
    ],
    [
      "R18 gh",
      [
        ["ghar", "ghAr"],
        ["dimagh", "dI.mAgh"],
        ["daagh", "dAAgh"],
      ],
    ],
    [
      "R19 aspiration is dropped, never English th or f",
      [
        ["tha", "tAA"],
        ["saath", "sAAt"],
        ["phir", "pIr"],
        ["bhai", "bAE"],
        ["dhoop", "dUUp"],
        ["kuchh", "kUch"],
        ["parhna", "pAr.nAA"],
      ],
    ],
    [
      "R20 ch",
      [
        ["chal", "chAl"],
        ["acha", "A.chAA"],
        ["achha", "A.chAA"],
        ["accha", "A.chAA"],
      ],
    ],
    ["R21 sh", [["shaam", "shAAm"]]],
    [
      "R22 q is k",
      [
        ["ishq", "Ishk"],
        ["ishk", "Ishk"],
        ["waqt", "vAkt"],
        ["wakt", "vAkt"],
        ["qadam", "kA.dAm"],
        ["kadam", "kA.dAm"],
      ],
    ],
    [
      "R23 w and v are one sound",
      [
        ["wafa", "vA.fAA"],
        ["vafa", "vA.fAA"],
        ["wo", "vO"],
        ["vo", "vO"],
        ["dawa", "dA.vAA"],
      ],
    ],
    [
      "R24 z and zh",
      [
        ["zindagi", "zIn.dA.gII"],
        ["mizhgan", "mIzh.gAn"],
      ],
    ],
    [
      "R25 ng",
      [
        ["rang", "rAng"],
        ["rangeen", "rAng.gIIn"],
      ],
    ],
    [
      "R26 doubled consonants",
      [
        ["pakka", "pAk.kAA"],
        ["gall", "gAl"],
        ["sadda", "sAd.dAA"],
      ],
    ],
    [
      "R27 final h",
      [
        ["yeh", "yE"],
        ["ye", "yE"],
        ["woh", "vO"],
        ["wo", "vO"],
        ["tarah", "tA.rAA"],
        ["jagah", "jA.gAA"],
        ["wajah", "vA.jAA"],
        ["rooh", "rUUh"],
      ],
    ],
    [
      "R29 c alone and x",
      [
        ["taxi", "tAk.sII"],
        ["cafe", "kA.fE"],
      ],
    ],
    [
      "Punjabi spellings",
      [
        ["assi", "As.sII"],
        ["tusi", "tU.sII"],
        ["kithe", "kI.tE"],
        ["munda", "mUn.dAA"],
        ["kudi", "kU.dII"],
        ["vekh", "vEx"],
        ["sanu", "sA.nUU"],
        ["tenu", "tE.nUU"],
        ["kiddan", "kId.dAn"],
      ],
    ],
  ] as const)("%s", (_rule, cases) => {
    for (const [word, expected] of cases) expect(key(word), word).toBe(expected);
  });

  it("R2/R4: short against long is near, never a mismatch (bat/raat, jit/geet)", () => {
    expect(scoreRhyme(ru("bat"), ru("raat")).kind).toBe("slant");
    expect(scoreRhyme(ru("jit"), ru("geet")).kind).toBe("slant");
  });

  it("R8: kesa, the informal spelling of kaisa, scores within the e/ai tolerance", () => {
    expect(scoreRhyme(ru("kesa"), ru("kaisa")).score).toBeGreaterThanOrEqual(0.9);
  });

  it("R10: or and aur, kon and kaun still rhyme (O/AU 0.85)", () => {
    expect(scoreRhyme(ru("or"), ru("aur")).kind).toBe("slant");
    expect(scoreRhyme(ru("kon"), ru("kaun")).score).toBeGreaterThanOrEqual(0.85);
  });

  it("R12: word-final aa.ii, aa.o, o.ii score as English diphthongs", () => {
    expect(scoreRhyme(respelled("bhai", "bhaa.ee"), english("high", "HH AY1"))).toMatchObject({
      kind: "slant",
    });
    expect(scoreRhyme(ru("jao"), english("now", "N AW1")).kind).toBe("slant");
    expect(scoreRhyme(ru("koi"), english("boy", "B OY1")).kind).toBe("slant");
    expect(scoreRhyme(respelled("bhai", "bhaa.ee"), english("high", "HH AY1")).flags).toContain(
      "diphthong",
    );
  });

  it("R13: a wrong nasal guess barely moves a score", () => {
    expect(scoreRhyme(ru("hai"), ru("hain")).score).toBeGreaterThanOrEqual(0.9);
    expect(scoreRhyme(ru("kahan"), ru("jaan")).kind).toBe("slant");
  });

  it("R18 and R24: gh~g and z~zh are close codas", () => {
    expect(scoreRhyme(ru("dimagh"), ru("dimaag")).score).toBeGreaterThanOrEqual(0.72);
    expect(scoreRhyme(ru("daagh"), ru("daag")).score).toBeGreaterThanOrEqual(0.9);
  });

  it("R19: saath rhymes with raat, not with the English bath", () => {
    expect(scoreRhyme(ru("saath"), ru("raat")).kind).toBe("perfect");
    expect(scoreRhyme(ru("saath"), english("bath", "B AE1 TH")).kind).not.toBe("perfect");
  });

  it("R28: izafat adds an e syllable to the word before", () => {
    expect(key("dil-e")).toBe("dI.lE");
    expect(key("gham-e")).toBe("ghA.mE");
  });

  it("R30: a vowelless word is guessed and marked estimated", () => {
    const [guess] = ru("xyzk");
    expect(guess?.estimated).toBe(true);
    expect(guess?.syllables).toHaveLength(2);
    expect(romanUrduRules("bht").estimated).toBe(true);
  });

  it("FR-LYR-04: mein, main, mai, mei score at least 0.8 on rules alone", () => {
    const forms = ["mein", "main", "mai", "mei"];
    for (const a of forms)
      for (const b of forms)
        if (a !== b)
          expect(scoreRhyme(ru(a), ru(b)).score, `${a}/${b}`).toBeGreaterThanOrEqual(0.8);
  });

  it("reads curated respellings exactly and rejects malformed ones", () => {
    expect(readRespelling("ka.haa~")?.map((s) => [s.nucleus, s.nasal])).toEqual([
      ["A", false],
      ["AA", true],
    ]);
    expect(readRespelling("bhaa.ee")?.map((s) => s.nucleus)).toEqual(["AA", "II"]);
    expect(readRespelling("kk")).toBeNull();
    expect(readRespelling("ka..ha")).toBeNull();
  });
});
