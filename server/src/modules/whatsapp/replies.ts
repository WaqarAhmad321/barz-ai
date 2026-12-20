import { POCKET_BARS_MAX, WHATSAPP_FORWARD_MAX, WHATSAPP_REPLY_MAX } from "@barz/shared";

const ELLIPSIS = "…";
const LIST_ITEM_PREVIEW_MAX = 60;

// Every reply is one WhatsApp message; cuts by code points so an emoji is never split.
export function fitMessage(text: string, max = WHATSAPP_REPLY_MAX): string {
  const characters = Array.from(text);
  return characters.length <= max ? text : `${characters.slice(0, max - 1).join("")}${ELLIPSIS}`;
}

function preview(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return fitMessage(oneLine, LIST_ITEM_PREVIEW_MAX);
}

export interface AppLinks {
  signUp: string;
  ideas: string;
  songs: string;
  song: (songId: string) => string;
}

export function appLinks(appOrigin: string): AppLinks {
  return {
    signUp: `${appOrigin}/sign-up`,
    ideas: `${appOrigin}/ideas`,
    songs: `${appOrigin}/`,
    song: (songId) => `${appOrigin}/songs/${songId}`,
  };
}

const barsCutNote = (cut: boolean) =>
  cut ? ` (Sirf pehle ${String(POCKET_BARS_MAX)} bars liye.)` : "";

export const HELP_TEXT = [
  "BARZ bot ye kar sakta hai:",
  "• idea <text>: idea save karo. Misal: idea raat ki train, khaali platform",
  "• new <naam>: <bars>: naya gaana. Misal: new Shehar: raat ki train / khaali platform",
  "• add <gaana>: <bars>: gaane ke end mein bars. Misal: add Shehar: neend nahi aati",
  "• list: tumhare gaane",
  "• ideas: tumhare naye ideas",
  "• help: ye list",
  "Seedha bhi likh sakte ho, jaise: Shehar mein ye bars daal do: …",
].join("\n");

export const REPLIES = {
  stranger: (links: AppLinks) =>
    `Salam! Ye BARZ AI hai: Urdu rap ka studio. Account banao: ${links.signUp}. Tumhara message team tak pohanch gaya hai.`,
  linked: "WhatsApp connect ho gaya ✅ Ab 'help' likho.",
  codeFailed:
    "Ye code kaam nahi kiya. Studio mein Settings → WhatsApp se naya code lo aur 'link <code>' bhejo.",
  tooManyCodeTries: "Bohat zyada ghalat codes. Ek ghante baad dobara try karo.",
  numberAlreadyConnected: "Ye number pehle se ek BARZ account se connected hai.",
  accountHasNumber:
    "Is account se pehle hi ek number connected hai. Studio mein Settings → WhatsApp se unlink karo, phir dobara try karo.",
  ideaSaved: (count: number, links: AppLinks) =>
    `Idea save ho gaya 💡 (${String(count)} ideas). Dekho: ${links.ideas}`,
  ideaLimit: (max: number, links: AppLinks) =>
    `Ideas ki limit (${String(max)}) poori ho gayi. Purane ideas delete karo: ${links.ideas}`,
  ideaUnreadable: "Ye idea save nahi ho saka. Sirf text bhejo, 2,000 characters tak.",
  voiceNote: "Voice notes abhi nahi chalte. Bar likh ke bhejo.",
  unknown: `Samajh nahi aaya. 'help' likho.\n\n${HELP_TEXT}`,
  help: HELP_TEXT,
  noSongs: (links: AppLinks) =>
    `Abhi koi gaana nahi. Studio mein naya gaana shuru karo: ${links.songs}`,
  songs: (songs: readonly { title: string; status: string }[], more: boolean, links: AppLinks) =>
    [
      "Tumhare gaane:",
      ...songs.map(
        (song, index) => `${String(index + 1)}. ${preview(song.title)} (${song.status})`,
      ),
      ...(more ? [`Sab gaane: ${links.songs}`] : []),
    ].join("\n"),
  songCreated: (
    song: { id: string; title: string },
    barCount: number,
    cut: boolean,
    links: AppLinks,
  ) =>
    `Naya gaana '${preview(song.title)}' bana diya, ${String(barCount)} bars ke saath.${barsCutNote(cut)} Studio mein kholo: ${links.song(song.id)}`,
  songLimit: (max: number, links: AppLinks) =>
    `Gaanon ki limit (${String(max)}) poori ho gayi. Purane gaane delete karo: ${links.songs}`,
  barsAdded: (title: string, barCount: number, cut: boolean) =>
    `'${preview(title)}' mein ${String(barCount)} bars add ho gaye.${barsCutNote(cut)} Undo chahiye to studio mein purana version restore karo.`,
  noBars: "Koi bar nahi mila. Aise likho: add <gaana>: pehla bar / doosra bar",
  songNotFound: (query: string, recent: readonly { title: string }[], links: AppLinks) =>
    [
      `'${preview(query)}' naam ka koi gaana nahi mila.`,
      ...(recent.length === 0
        ? [`Studio mein naya gaana shuru karo: ${links.songs}`]
        : [
            "Tumhare gaane:",
            ...recent.map((song, index) => `${String(index + 1)}. ${preview(song.title)}`),
          ]),
    ].join("\n"),
  pickSong: (songs: readonly { title: string }[], cut: boolean) =>
    `Kaunsa gaana? ${songs.map((song, index) => `${String(index + 1)}) ${preview(song.title)}`).join(" ")}. Number bhejo.${barsCutNote(cut)}`,
  songGone: "Ye gaana ab studio mein nahi hai. Dobara 'add <gaana>: <bars>' bhejo.",
  songArchived: "Ye gaana archived hai. Studio mein unarchive karo, phir bars bhejo.",
  draftFull: "Is gaane ka draft bhar gaya hai. Studio mein jagah banao, phir bars bhejo.",
  saveConflict: "Gaana abhi kahin aur edit ho raha tha. Thori der baad dobara bhejo.",
  noIdeas: "Abhi koi idea nahi. 'idea <text>' likh ke bhejo.",
  ideas: (ideas: readonly { text: string }[], more: boolean, links: AppLinks) =>
    [
      "Tumhare ideas:",
      ...ideas.map((idea, index) => `${String(index + 1)}. ${preview(idea.text)}`),
      ...(more ? [`Sab ideas: ${links.ideas}`] : []),
    ].join("\n"),
} as const;

export const ATTACHMENT_PLACEHOLDER = "[attachment]";

// The owner answers leads from his own WhatsApp, so the forward carries the full number.
export function leadForward(phone: string, text: string, hasAttachment: boolean): string {
  const body = [hasAttachment ? ATTACHMENT_PLACEHOLDER : "", text.trim()]
    .filter((part) => part !== "")
    .join(" ");
  return fitMessage(
    `BARZ lead ${phone}:\n${body === "" ? "(empty message)" : body}`,
    WHATSAPP_FORWARD_MAX,
  );
}
