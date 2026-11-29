import type { Draft } from "@barz/shared";
import type { Seeder } from "../../core/seed.js";
import type { SongsModule } from "./index.js";

const DEMO_TITLE = "Shehar Ki Raat";
const DEMO_LIST_LIMIT = 100;

const DEMO_DRAFT: Draft = {
  sections: [
    {
      id: "demo-verse-1",
      type: "verse",
      label: "",
      bars: [
        { id: "demo-bar-01", text: "Raat ki sarak pe chalta, dil mein hai toofan" },
        { id: "demo-bar-02", text: "Har gali mein kahani, har mod pe imtihaan" },
        { id: "demo-bar-03", text: "Mic pe jab aata hoon, sab ho jaate hairaan" },
        { id: "demo-bar-04", text: "Lafzon ka khazana, yehi meri pehchaan" },
      ],
    },
    {
      id: "demo-hook-1",
      type: "hook",
      label: "",
      bars: [
        { id: "demo-bar-05", text: "Shehar ki raat, baat hai khaas" },
        { id: "demo-bar-06", text: "Beat pe flow, never lose the pace" },
      ],
    },
  ],
};

// A demo song with a short verse and hook, written through the real services.
export function createSongsSeeder(module: SongsModule): Seeder {
  return async (seed) => {
    if (seed.artist === null) {
      return {};
    }
    const userId = seed.artist.id;
    const existing = await module.songs.list(userId, {
      limit: DEMO_LIST_LIMIT,
      archived: false,
      sort: "recent",
    });
    const found = existing.items.find((song) => song.title === DEMO_TITLE);
    if (found !== undefined) {
      return { song_id: found.id };
    }
    const song = await module.songs.create(userId, {
      title: DEMO_TITLE,
      brief: {
        theme: "A night drive through Karachi, chasing the dream",
        moods: ["introspective", "motivational"],
        bpm_min: 85,
        bpm_max: 95,
      },
    });
    await module.songs.saveDraft(userId, song.id, { base_revision: 0, draft: DEMO_DRAFT });
    return { song_id: song.id };
  };
}
