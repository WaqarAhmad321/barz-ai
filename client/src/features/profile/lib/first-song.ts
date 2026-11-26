import {
  draftSaved,
  songDetail,
  type DraftSaveRequest,
  type SongCreateRequest,
} from "@barz/shared";
import { request } from "@/shared/api/request";
import type { LandingIntent } from "@/shared/session/landing-intent";

const FIRST_DRAFT_REVISION = 0;
const DEFAULT_STUDIO_TAB = "write";

function newDraftId(): string {
  return crypto.randomUUID();
}

function createRequestFor(intent: LandingIntent): SongCreateRequest {
  return intent.bpm === undefined ? {} : { brief: { bpm_min: intent.bpm, bpm_max: intent.bpm } };
}

function draftFor(bars: string): DraftSaveRequest {
  return {
    base_revision: FIRST_DRAFT_REVISION,
    draft: {
      sections: [
        {
          id: newDraftId(),
          type: "verse",
          label: "",
          bars: bars.split("\n").map((text) => ({ id: newDraftId(), text })),
        },
      ],
    },
  };
}

export async function createFirstSong(intent: LandingIntent): Promise<string> {
  const song = await request(songDetail, {
    method: "POST",
    url: "/songs",
    data: createRequestFor(intent),
  });
  if (intent.bars !== undefined) {
    await request(draftSaved, {
      method: "PUT",
      url: `/songs/${encodeURIComponent(song.id)}/draft`,
      data: draftFor(intent.bars),
    });
  }
  return `/songs/${encodeURIComponent(song.id)}/${intent.service ?? DEFAULT_STUDIO_TAB}`;
}
