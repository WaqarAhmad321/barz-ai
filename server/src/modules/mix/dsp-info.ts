import type { CoreServices } from "../../app.js";
import { dspVersion, presetCatalogue, type PresetCatalogue } from "./dsp-client.js";

const REFRESH_MS = 5 * 60 * 1000;

interface Cached<T> {
  value: T;
  at: number;
}

// The preset catalogue and dsp_version, read from the audio service and refreshed every 5 minutes.
export function createDspInfo(core: CoreServices) {
  let catalogue: Cached<PresetCatalogue> | null = null;
  let version: Cached<string> | null = null;
  const fresh = (cached: Cached<unknown>) => core.clock.now().getTime() - cached.at < REFRESH_MS;

  return {
    async presets(): Promise<PresetCatalogue> {
      if (catalogue !== null && fresh(catalogue)) {
        return catalogue.value;
      }
      const value = await core.audio.request("/v1/dsp/presets", undefined, presetCatalogue, {
        method: "GET",
      });
      catalogue = { value, at: core.clock.now().getTime() };
      return value;
    },

    async version(): Promise<string> {
      if (version !== null && fresh(version)) {
        return version.value;
      }
      const { dsp_version } = await core.audio.request("/v1/dsp/version", undefined, dspVersion, {
        method: "GET",
      });
      version = { value: dsp_version, at: core.clock.now().getTime() };
      return dsp_version;
    },
  };
}

export type DspInfo = ReturnType<typeof createDspInfo>;
