import type { TakeAnalysis } from "@barz/shared";
import type { DspTakeAnalysis } from "./dsp-client.js";

// The 31 third-octave band centres (20 Hz–20 kHz) of the analysis spectrum, in order.
export const THIRD_OCTAVE_HZ = [
  20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10_000, 12_500, 16_000, 20_000,
] as const;

const MAX_CREST_DB = 100;

// What the auto engineer reads, taken from a take's stored analysis.
export function dspAnalysisInput(analysis: TakeAnalysis): DspTakeAnalysis {
  const { quality } = analysis;
  const hum = quality.hum;
  const sibilance = quality.sibilance;
  const crest = quality.crest_factor_db;
  return {
    integrated_lufs: quality.integrated_lufs,
    active_level_dbfs: quality.active_level_dbfs,
    noise_floor_dbfs: quality.noise_floor_dbfs,
    snr_db: quality.snr_db,
    true_peak_dbtp: quality.true_peak_dbtp,
    clipped_sample_ratio: quality.clipped_sample_ratio,
    crest_factor_db: crest === null ? null : Math.min(MAX_CREST_DB, Math.max(0, crest)),
    f0_median_hz: quality.f0_median_hz,
    f0_p10_hz: quality.f0_p10_hz,
    hum:
      hum.freq_hz === null || hum.level_dbfs === null
        ? null
        : { fundamental_hz: hum.freq_hz, level_dbfs: hum.level_dbfs },
    sibilance:
      sibilance.ratio_p95_db === null || sibilance.peak_hz === null
        ? null
        : { ratio_p95_db: sibilance.ratio_p95_db, peak_hz: sibilance.peak_hz },
    plosives: { per_minute: quality.plosives.per_minute },
    breaths: analysis.breaths.map((breath) => ({
      start_ms: breath.start_ms,
      end_ms: breath.end_ms,
    })),
    spectrum_third_octave_db: quality.spectrum_third_octave_db.flatMap((db, index) => {
      const hz = THIRD_OCTAVE_HZ[index];
      return hz === undefined ? [] : [{ hz, db }];
    }),
  };
}
