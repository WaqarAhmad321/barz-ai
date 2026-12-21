import type { RouteConfig } from "@asteasolutions/zod-to-openapi";
import { aiEndpoints } from "../contracts/ai.js";
import { analysisEndpoints } from "../contracts/analysis.js";
import { authEndpoints } from "../contracts/auth.js";
import { beatsEndpoints } from "../contracts/beats.js";
import { coreEndpoints } from "../contracts/core.js";
import { dashboardEndpoints } from "../contracts/dashboard.js";
import { ideasEndpoints } from "../contracts/ideas.js";
import { healthEndpoints } from "../contracts/health.js";
import { mixEndpoints } from "../contracts/mix.js";
import { profileEndpoints } from "../contracts/profile.js";
import { recordingsEndpoints } from "../contracts/recordings.js";
import { songHistoryEndpoints } from "../contracts/song-history.js";
import { songsEndpoints } from "../contracts/songs.js";
import { stemsEndpoints } from "../contracts/stems.js";
import { whatsappEndpoints } from "../contracts/whatsapp.js";

export const apiEndpoints: readonly RouteConfig[] = [
  ...healthEndpoints,
  ...coreEndpoints,
  ...authEndpoints,
  ...profileEndpoints,
  ...songsEndpoints,
  ...songHistoryEndpoints,
  ...dashboardEndpoints,
  ...ideasEndpoints,
  ...whatsappEndpoints,
  ...aiEndpoints,
  ...beatsEndpoints,
  ...recordingsEndpoints,
  ...analysisEndpoints,
  ...mixEndpoints,
  ...stemsEndpoints,
];
