import type { TempoClass } from "@/lib/marks";

export const site = {
  name: "BARZ AI",
  title: "BARZ AI · Bars adhoore? Poore karo.",
  description:
    "Likho tum. Bolo tum. Baqi kaam studio ka. Apne bars likho, rhymes kaan se milti dikhein, phir unhe track banao.",
  ogAlt: "BARZ AI: Bars adhoore? Poore karo.",
  skipLink: "Seedha bars pe jao",
};

export const nav = {
  label: "Main",
  home: "BARZ AI, shuru pe jao",
  sections: [{ id: "write", label: "Write" }],
  logIn: "Log in",
  studio: "Studio kholo",
  menuOpen: "Menu kholo",
  menuClose: "Menu band karo",
  menuTitle: "Menu",
  whatsapp: "WhatsApp karo",
  theme: "Light ya dark",
};

export const hero = {
  headline: ["Bars adhoore?", "Poore karo."],
  line: "Likho tum. Bolo tum. Baqi kaam studio ka.",
  tabsLabel: "Studio",
  examples: [
    [
      "Qalam se kaati raatein, siyahi mein ghuli jawani",
      "Jo zakhm chhupaye duniya se, woh ban gaye zubani",
      "Woh poochte the kya milega, maine suna di kahani",
      "Ab har verse pe mera naam, har bar meri nishani",
    ],
    [
      "Tere jaane ke baad bhi ghar mein tera intezaar hai",
      "Dil ki dukaan khuli hai, bas band yeh kaarobaar hai",
      "Do cup chai banata hoon, aadat se dil laachaar hai",
      "Tu har subah ki khabar thi, ab khaali har akhbaar hai",
    ],
    [
      "Bijli kaatne walon ke ghar roshan, phir bhi main hater",
      "Woh waade aaj karte hain, aur poore karte hain later",
      "Hum ne mombatti mein parh ke khud ko banaya creator",
      "Phir bhi sach bolo to log kehte hain traitor",
    ],
    [
      "Tum trend ke peeche bhaage, hum trend ki bunyaad",
      "Tumhara verse copy-paste, meri har line ijaad",
      "Jis mic se tum darte ho, woh mic mujhse aabaad",
      "Tum chart pe ek hafte, hum dilon mein umar bhar yaad",
    ],
  ],
  write: {
    tab: "Write",
    label: "Apne bars",
    action: "Bars save karo",
  },
  record: {
    tab: "Record",
    bpmLabel: "Beat ka BPM",
    tap: "Tap",
    tapLabel: "Beat pe Tap dabao, BPM khud aa jayega",
    action: "Record karo",
    empty: "Write mein bars likho, yahan har bar ki raftaar dikhegi.",
    bpmHint: "60 se 200 tak",
  },
};

// The song that runs through the page's demos (spec: "Wohi Log").
export const verse = [
  "Gira tha jab, koi na bana mera yaar",
  "Aaj wohi log kehte, bhai tu toh hai star",
  "Phone pe phone, har taraf unka shor",
  "Main wohi hoon, bas mic pe thoda aur zor",
];

export const barBox = {
  placeholder: "Pehla bar yahan likho",
  cut: "4 bars aur 400 characters tak jaate hain. Baqi hata diye.",
  syllablesLabel: "syllables",
};

export const writeSection = {
  id: "write",
  headline: "Spelling alag. Awaaz ek.",
  line: "Roman Urdu ho ya English, rhyme kaan se milti hai.",
  query: "yaar",
  groups: { perfect: "Pakki", close: "Kareeb", long: "Lambi" },
};

export const closeSection = {
  id: "agla-bar",
  headline: "Agla bar tumhara.",
  label: "Apna pehla bar",
  action: "Bars save karo",
};

export const footer = {
  copyright: "© BARZ AI",
  logIn: "Log in",
  credits: "Credits",
  whatsapp: "WhatsApp karo",
  label: "Footer",
};

export const whatsapp = {
  greeting: "Salam BARZ! Mujhe studio ki details aur access chahiye.",
};

export const credits = {
  title: "Credits · BARZ AI",
  description: "Is page pe lagne wale fonts aur lyric engine ke data ke licence.",
  headline: "Credits",
  line: "Is page pe jo fonts aur data lagta hai, us ke banane walon ka shukriya. Har ek ka licence yahan hai.",
  back: "Wapas shuru pe",
  home: "BARZ AI, shuru pe jao",
  fontsHeading: "Fonts",
  dataHeading: "Lyric engine ka data",
  dataLine: "Rhymes aur syllables in sources se bane data pe chalte hain.",
  noticeHeading: "Licence ki poori ibarat",
  licenceLabel: "Licence",
  sourceLabel: "Source",
  fonts: [
    {
      name: "Archivo",
      by: "Omnibus-Type",
      licence: "SIL Open Font License 1.1",
      licenceUrl: "https://openfontlicense.org/open-font-license-official-text/",
      sourceUrl: "https://github.com/Omnibus-Type/Archivo",
    },
    {
      name: "Noto Nastaliq Urdu",
      by: "Google",
      licence: "SIL Open Font License 1.1",
      licenceUrl: "https://openfontlicense.org/open-font-license-official-text/",
      sourceUrl: "https://github.com/notofonts/nastaliq",
    },
  ],
};

// The engine's tempo class at the chosen BPM; "steady" has no word, so only the numbers show.
const paceWords: Readonly<Record<TempoClass, string | null>> = {
  relaxed: "aaram se",
  steady: null,
  quick: "tez",
  crowded: "double-time",
};

export function paceWord(tempo: TempoClass): string | null {
  return paceWords[tempo];
}

const perBeatFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export function perBeat(syllables: number): string {
  return perBeatFormat.format(syllables / 4);
}

export function syllableCount(count: number): string {
  return `${count} ${barBox.syllablesLabel}`;
}

export function barReadout(barNumber: number, syllables: number, beats: string): string {
  return `Bar ${barNumber} · ${syllables} syllables · ${beats} har beat`;
}

export function barSummary(
  barNumber: number,
  syllables: number,
  rhymes: readonly string[],
): string {
  const rhymePart = rhymes.length > 0 ? ` Rhyme: ${rhymes.join(", ")}.` : "";
  return `Bar ${barNumber}: ${syllables} syllables.${rhymePart}`;
}

export function finderSummary(query: string, results: readonly string[]): string {
  return `'${query}' ki rhymes: ${results.join(", ")}.`;
}
