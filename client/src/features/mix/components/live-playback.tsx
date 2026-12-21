import { Pause, Play, Repeat, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { Mix } from "@barz/shared";
import type { TimeRange } from "@/shared/audio/peaks-waveform";
import { useTransport, useTransportState } from "@/shared/audio/transport-context";
import { Button } from "@/shared/ui/button";
import { Slider } from "@/shared/ui/slider";
import { SpectrumView, useLiveEngine } from "../live";

const SECONDS_PER_MINUTE = 60;
const SEEK_STEP_S = 0.1;

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  return `${String(minutes)}:${String(whole % SECONDS_PER_MINUTE).padStart(2, "0")}`;
}

// Follows the engine's clock once per frame while it plays; the engine owns the time.
function usePlayhead(currentTime: () => number, playing: boolean): number {
  const [position, setPosition] = useState(0);
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      setPosition(currentTime());
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [currentTime, playing]);
  return position;
}

// The instant preview: the mix runs through the browser's own effect chain, so every knob change
// is heard at once. Renders and the export still come from the audio service.
export function LivePlayback({
  songId,
  mix,
  solo,
  master,
  loopRange,
}: {
  readonly songId: string;
  readonly mix: Mix;
  readonly solo: readonly string[];
  readonly master: boolean;
  readonly loopRange: TimeRange | null;
}) {
  const live = useLiveEngine(songId, mix, { solo, master });
  const playing = live.playback === "playing";
  const position = usePlayhead(live.currentTime, playing);
  const shown = playing ? position : live.currentTime();
  const transport = useTransport();
  const shellPlaying = useTransportState().status === "playing";

  // One player at a time: the studio's transport starting pauses live sound, and Play live
  // pauses the transport.
  const { pause } = live;
  useEffect(() => {
    if (shellPlaying) pause();
  }, [shellPlaying, pause]);

  const toggleLoop = () => {
    if (live.loop !== null) live.setLoop(null);
    else live.setLoop(loopRange ?? { start: 0, end: live.duration });
  };

  if (live.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 type-body text-danger">
        Live sound couldn't load the audio.
        <Button variant="secondary" onClick={live.retry}>
          <RotateCw aria-hidden />
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={live.status !== "ready"}
          onClick={() => {
            if (playing) {
              live.pause();
              return;
            }
            transport.pause();
            void live.play();
          }}
        >
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? "Pause live" : "Play live"}
        </Button>
        <Button variant="ghost" aria-pressed={live.loop !== null} onClick={toggleLoop}>
          <Repeat aria-hidden />
          Loop
        </Button>
        <span className="type-data text-ink-soft" aria-live="polite">
          {live.status === "ready"
            ? `${clock(shown)} / ${clock(live.duration)}`
            : "Loading the beat and takes…"}
        </span>
      </div>
      <Slider
        thumbLabels={["Live position"]}
        min={0}
        max={Math.max(live.duration, SEEK_STEP_S)}
        step={SEEK_STEP_S}
        value={[shown]}
        disabled={live.status !== "ready"}
        onValueChange={([seconds]) => {
          if (seconds !== undefined) live.seek(seconds);
        }}
      />
      <SpectrumView analyser={live.analyser} playing={playing} />
      <p className="type-label text-ink-soft">
        Live sound is an instant preview made in your browser. Noise reduction, plosive and breath
        control, the vocal rider, the multiband compressor and a changed effect order are heard in
        renders and the export, which still come from the full audio engine.
      </p>
    </div>
  );
}
