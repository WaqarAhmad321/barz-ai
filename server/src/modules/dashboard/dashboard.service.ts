import {
  ACTIVITY_ITEMS_MAX,
  activityItem,
  CONTINUE_SONGS_MAX,
  IDEAS_CARD_MAX,
  type ActivityItem,
  type DashboardSummary,
  type IdeasCard,
} from "@barz/shared";
import type { CoreServices } from "../../app.js";
import { ideasModule } from "../ideas/index.js";
import { songsModule } from "../songs/index.js";
import { dashboardSourcesOf } from "./links.js";

function newestFirst(a: { at: string; id: string }, b: { at: string; id: string }): number {
  const byTime = new Date(b.at).getTime() - new Date(a.at).getTime();
  if (byTime !== 0) {
    return byTime;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function createDashboardService(core: CoreServices) {
  const songs = songsModule(core);
  const ideas = ideasModule(core);

  async function activity(userId: string): Promise<ActivityItem[]> {
    const sources = [...dashboardSourcesOf(core).values()];
    const [songEvents, ...others] = await Promise.all([
      songs.listRecentSongEvents(userId, { limit: ACTIVITY_ITEMS_MAX }),
      ...sources.map((source) => source.recent(userId, ACTIVITY_ITEMS_MAX)),
    ]);
    const items = [
      ...songEvents.map(({ song_id, event }) => ({ ...event, song_id })),
      ...others.flat(),
    ];
    const newest = items.sort(newestFirst);
    const titles = await songs.getSongTitles(userId, [
      ...new Set(newest.map((item) => item.song_id)),
    ]);
    const named: ActivityItem[] = [];
    for (const item of newest) {
      const title = titles.get(item.song_id);
      const parsed =
        title === undefined ? null : activityItem.safeParse({ ...item, song_title: title });
      if (parsed?.success === true) {
        named.push(parsed.data);
      }
      if (named.length === ACTIVITY_ITEMS_MAX) {
        break;
      }
    }
    return named;
  }

  // The card is optional: a failed lookup hides it and never fails the summary.
  async function ideasCard(userId: string): Promise<IdeasCard | null> {
    try {
      const [count, recent] = await Promise.all([
        ideas.countForUser(userId),
        ideas.listRecent(userId, { limit: IDEAS_CARD_MAX }),
      ]);
      return { count, recent };
    } catch (error) {
      core.logger.warn({ err: error }, "dashboard ideas lookup failed");
      return null;
    }
  }

  return {
    async summary(userId: string): Promise<DashboardSummary> {
      const sources = dashboardSourcesOf(core);
      const countOf = (name: "takes" | "suggestions") =>
        sources.get(name)?.count?.(userId) ?? Promise.resolve(0);
      const [stats, continueSongs, recent, takes, suggestions, ideasInbox] = await Promise.all([
        songs.getSongStats(userId),
        songs.listForDashboard(userId, { limit: CONTINUE_SONGS_MAX }),
        activity(userId),
        countOf("takes"),
        countOf("suggestions"),
        ideasCard(userId),
      ]);
      const { by_status } = stats;
      return {
        counts: { ...by_status, archived: stats.archived, total: stats.total },
        stats: {
          in_progress: by_status.idea + by_status.writing + by_status.recording + by_status.mixing,
          finished: by_status.finished,
          bars_written: stats.bars_written,
          takes_recorded: takes,
          ideas_kept: suggestions,
        },
        continue: continueSongs,
        activity: recent,
        ideas: ideasInbox,
      };
    },
  };
}
