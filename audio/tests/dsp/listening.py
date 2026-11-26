"""Renders loudness-matched before/after pairs from real recordings for a human listening test.

    cd audio && uv run python -m tests.dsp.listening "$LISTENING_SET_DIR" ./listening-out \\
        --style trap --beat "$LISTENING_SET_DIR/beats/trap.flac"

For every vocal file it writes `<name>/before.flac` (the raw take) and `<name>/after.flac` (the
chain), both at the same integrated loudness so "louder" can't pass for "better"; with a beat,
also `mix_before.flac` (bypass mix), `mix_after.flac` and `master.flac`. Blind copies `A.flac` and
`B.flac` are shuffled per file with the answer in `answers.json`, and `report.json` holds the
objective checks from spec §9 (noise floor, sibilance ratio, master loudness and true peak).
Auto settings come from `<name>.analysis.json` next to the vocal when present (the analysis
service's take measurements), otherwise from the quick measurements below.
"""

import argparse
import json
import random
import shutil
from pathlib import Path

import librosa
import numpy as np
from scipy import signal

from app.core.audio_files import write_flac
from app.core.ffmpeg import decode_to_float, probe
from app.dsp.audio_io import conform, resample
from app.dsp.auto import PlosiveMeasure, SibilanceMeasure, SpectrumBand, TakeAnalysis, auto_engineer
from app.dsp.chain import render_chain
from app.dsp.filters import Audio, db_to_gain
from app.dsp.master import master
from app.dsp.meters import (
    frame_power,
    integrated_lufs,
    measure,
    noise_floor_dbfs,
    power_db,
    sibilance_ratio_db,
    true_peak_dbtp,
)
from app.dsp.mix import MixInputs, render_mix
from app.dsp.models import BeatPlan, Duck, MixPlan, MixTrack
from app.dsp.presets import PRESETS, STYLE_IDS, StyleId
from app.dsp.range import full_window
from app.dsp.resolve import master_plan, resolve_track, style_buses
from app.dsp.timeline import SESSION_RATE_HZ

AUDIO_SUFFIXES = {".wav", ".flac", ".mp3", ".m4a", ".ogg", ".webm", ".aiff"}
MATCH_LUFS = -20.0
LISTEN_HEADROOM_DBFS = -1.0
THIRD_OCTAVES = (63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
                 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000)  # fmt: skip
ACTIVE_FRAME = 2048
CLIP_LEVEL = 0.999
YIN_RANGE_HZ = (60.0, 500.0)
BLIND_SEED = 20261126
LOCAL_STEM_KEY = "local/00/" + "0" * 32 + ".flac"
LOCAL_BEAT_KEY = "local/00/" + "1" * 32 + ".flac"


def load(path: Path) -> tuple[Audio, int]:
    probed = probe(path)
    if probed.audio is None:
        raise SystemExit(f"{path} has no audio stream.")
    decoded = decode_to_float(path, probed)
    return np.asarray(decoded, dtype=np.float64).T, probed.audio.sample_rate


def quick_analysis(take: Audio) -> TakeAnalysis:
    """A rough stand-in for the analysis service, enough for the auto rules to act on."""
    rate = SESSION_RATE_HZ
    power = frame_power(take, ACTIVE_FRAME)
    levels = power_db(power[power > 0])
    active = float(
        power_db(float(power[power > 0][levels >= np.percentile(levels, 95) - 15].mean()))
    )
    floor = noise_floor_dbfs(take, rate)
    peak = float(np.max(np.abs(take)))
    spectrum_freqs, psd = _welch(take, rate)
    bands = []
    for centre in THIRD_OCTAVES:
        lo, hi = centre / 2 ** (1 / 6), centre * 2 ** (1 / 6)
        energy = psd[(spectrum_freqs >= lo) & (spectrum_freqs < hi)].sum()
        bands.append(SpectrumBand(hz=centre, db=float(power_db(float(energy)))))
    sibilant = (spectrum_freqs >= 4000) & (spectrum_freqs <= 12000)
    f0 = librosa.yin(take.astype(np.float32), fmin=YIN_RANGE_HZ[0], fmax=YIN_RANGE_HZ[1], sr=rate)
    voiced = f0[(f0 > YIN_RANGE_HZ[0] * 1.05) & (f0 < YIN_RANGE_HZ[1] * 0.95)]
    ratio = sibilance_ratio_db(take, rate)
    return TakeAnalysis(
        integrated_lufs=integrated_lufs(take, rate),
        active_level_dbfs=active,
        noise_floor_dbfs=floor,
        snr_db=None if floor is None else active - floor,
        true_peak_dbtp=true_peak_dbtp(take),
        clipped_sample_ratio=float(np.mean(np.abs(take) >= CLIP_LEVEL)),
        crest_factor_db=float(20 * np.log10(peak) - active) if peak > 0 else None,
        f0_median_hz=float(np.median(voiced)) if voiced.size else None,
        f0_p10_hz=float(np.percentile(voiced, 10)) if voiced.size else None,
        hum=None,
        sibilance=None
        if ratio is None
        else SibilanceMeasure(
            ratio_p95_db=ratio, peak_hz=float(spectrum_freqs[sibilant][np.argmax(psd[sibilant])])
        ),
        plosives=PlosiveMeasure(per_minute=1.0),
        breaths=[],
        spectrum_third_octave_db=bands,
    )


def _welch(x: Audio, rate: int) -> tuple[Audio, Audio]:
    freqs, psd = signal.welch(x, rate, nperseg=8192)
    return freqs, psd


def matched(x: Audio, target_lufs: float) -> Audio:
    loudness = integrated_lufs(x, SESSION_RATE_HZ)
    return x if loudness is None else x * db_to_gain(target_lufs - loudness)


def save(path: Path, x: Audio, rate: int = SESSION_RATE_HZ) -> None:
    write_flac(
        np.atleast_2d(np.clip(x, -1, 1)).T.astype(np.float32), rate, path.with_suffix(".flac"), 24
    )


def mix_tracks(stem: Audio, style: StyleId) -> tuple[MixPlan, MixPlan]:
    resolved = resolve_track(style, "main")
    track = MixTrack(
        id="main",
        role="main",
        stem_key=LOCAL_STEM_KEY,
        offset_ms=0.0,
        nudge_ms=0.0,
        clip=None,
        gain_trim_db=0.0,
        auto_level=True,
        level_offset_lu=resolved.level_offset_lu,
        pan=0.0,
        mute=False,
        sends=resolved.sends,
    )
    beat = BeatPlan(
        key=LOCAL_BEAT_KEY,
        gain_trim_db=0.0,
        auto_level=True,
        mute=False,
        duck=Duck(mode="presence", depth_db=2.0),
    )
    processed = MixPlan(
        variant="processed",
        range=None,
        solo=[],
        beat=beat,
        tracks=[track],
        buses=style_buses(style, None),
    )
    return processed, processed.model_copy(update={"variant": "bypass"})


def render_one(
    source: Path, out_dir: Path, style: StyleId, beat: Audio | None, rng: random.Random
) -> dict:
    raw, rate = load(source)
    take = conform(raw, rate, 1)[0]
    analysis_path = source.with_suffix(".analysis.json")
    if analysis_path.exists():
        analysis = TakeAnalysis.model_validate_json(analysis_path.read_text())
    else:
        analysis = quick_analysis(take)
    auto = auto_engineer("main", PRESETS[style], analysis)
    plan = resolve_track(style, "main", auto=auto).chain
    result = render_chain(take, plan, full_window(take.size))
    folder = out_dir / source.stem
    folder.mkdir(parents=True, exist_ok=True)
    before, after = matched(take[None, :], MATCH_LUFS), matched(result.audio, MATCH_LUFS)
    save(folder / "before", before)
    save(folder / "after", after)
    flip = rng.random() < 0.5
    shutil.copyfile(folder / ("after.flac" if flip else "before.flac"), folder / "A.flac")
    shutil.copyfile(folder / ("before.flac" if flip else "after.flac"), folder / "B.flac")
    report: dict[str, object] = {
        "file": source.name,
        "analysis": "analysis service" if analysis_path.exists() else "quick measurement",
        "auto_actions": [action.model_dump() for action in auto.actions],
        "noise_floor_dbfs_matched": [
            noise_floor_dbfs(before, SESSION_RATE_HZ),
            noise_floor_dbfs(after, SESSION_RATE_HZ),
        ],
        "sibilance_ratio_db": [
            sibilance_ratio_db(take, SESSION_RATE_HZ),
            sibilance_ratio_db(result.audio, SESSION_RATE_HZ),
        ],
        "stage_report": [
            entry.model_dump(exclude_none=True) for entry in result.stage_report if entry.applied
        ],
        "answer": {"A": "after" if flip else "before", "B": "before" if flip else "after"},
    }
    if beat is not None:
        processed, bypass = mix_tracks(result.audio, style)
        mixed = render_mix(processed, MixInputs({"main": result.audio}, beat)).audio
        plain = render_mix(bypass, MixInputs({"main": take[None, :]}, beat)).audio
        save(folder / "mix_after", matched(mixed, MATCH_LUFS))
        save(folder / "mix_before", matched(plain, MATCH_LUFS))
        mastered = master(resample(mixed, SESSION_RATE_HZ, 44100), master_plan("streaming"), 44100)
        save(folder / "master", mastered.audio, 44100)
        report["master"] = mastered.result.model_dump()
        report["mix_measurements"] = measure(mixed, SESSION_RATE_HZ).model_dump()
    return report


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("input_dir", type=Path)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--style", choices=STYLE_IDS, default="clean")
    parser.add_argument("--beat", type=Path, default=None)
    args = parser.parse_args()
    beat = None
    if args.beat is not None:
        beat_raw, beat_rate = load(args.beat)
        beat = conform(beat_raw, beat_rate, 2)
    rng = random.Random(BLIND_SEED)  # noqa: S311
    sources = sorted(
        p for p in args.input_dir.iterdir() if p.suffix.lower() in AUDIO_SUFFIXES and p != args.beat
    )
    args.output_dir.mkdir(parents=True, exist_ok=True)
    reports = [render_one(source, args.output_dir, args.style, beat, rng) for source in sources]
    answers = {report["file"]: report.pop("answer") for report in reports}
    (args.output_dir / "answers.json").write_text(json.dumps(answers, indent=2))
    (args.output_dir / "report.json").write_text(json.dumps(reports, indent=2, default=str))
    print(f"Rendered {len(reports)} vocals into {args.output_dir}; give listeners only A/B files.")


if __name__ == "__main__":
    main()
