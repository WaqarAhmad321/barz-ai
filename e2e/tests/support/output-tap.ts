import type { Page } from "@playwright/test";

export interface OutputReading {
  readonly rmsDb: number;
  // The longest run of digital silence inside the window.
  readonly longestSilenceMs: number;
  // The beat's click sits at 1.5 kHz; the voice's fundamentals at 160 to 240 Hz.
  readonly voiceBandDb: number;
  readonly clickBandDb: number;
}

// Page code, as text: this workspace has no browser types.
const TAP_SCRIPT = `(() => {
    const taps = new Map();
    const connect = AudioNode.prototype.connect;
    function tapped(target, ...rest) {
      if (target instanceof AudioDestinationNode) {
        let tap = taps.get(this.context);
        if (tap === undefined) {
          tap = this.context.createAnalyser();
          tap.fftSize = 32_768;
          tap.smoothingTimeConstant = 0;
          taps.set(this.context, tap);
        }
        Reflect.apply(connect, this, [tap]);
      }
      return Reflect.apply(connect, this, [target, ...rest]);
    }
    Object.defineProperty(AudioNode.prototype, "connect", { value: tapped });
    Object.defineProperty(window, "readOutput", {
      value: () => {
        const [tap] = taps.values();
        if (tap === undefined) return null;
        const samples = new Float32Array(tap.fftSize);
        tap.getFloatTimeDomainData(samples);
        const bins = new Float32Array(tap.frequencyBinCount);
        tap.getFloatFrequencyData(bins);
        const rate = tap.context.sampleRate;
        const band = (low, high) => {
          let power = 0;
          for (
            let bin = Math.floor((low * tap.fftSize) / rate);
            bin <= Math.ceil((high * tap.fftSize) / rate);
            bin += 1
          ) {
            power += 10 ** ((bins[bin] ?? -200) / 10);
          }
          return 10 * Math.log10(power);
        };
        let power = 0;
        let run = 0;
        let longest = 0;
        for (const sample of samples) {
          power += sample * sample;
          run = Math.abs(sample) < 1e-7 ? run + 1 : 0;
          longest = Math.max(longest, run);
        }
        return {
          rmsDb: 10 * Math.log10(power / samples.length + 1e-20),
          longestSilenceMs: (longest / rate) * 1000,
          voiceBandDb: band(150, 250),
          clickBandDb: band(1300, 1700),
        };
      },
    });
})();`;

// Listens to everything the page sends to the speakers, before any page script runs.
export async function tapOutput(page: Page): Promise<void> {
  await page.addInitScript({ content: TAP_SCRIPT });
}

export async function readOutput(page: Page): Promise<OutputReading> {
  const reading: unknown = await page.evaluate("window.readOutput()");
  if (typeof reading !== "object" || reading === null) {
    throw new Error("Nothing on the page has connected to the speakers yet.");
  }
  const read = (name: keyof OutputReading): number => {
    const value: unknown = Reflect.get(reading, name);
    if (typeof value !== "number") throw new Error(`The reading has no ${name}.`);
    return value;
  };
  return {
    rmsDb: read("rmsDb"),
    longestSilenceMs: read("longestSilenceMs"),
    voiceBandDb: read("voiceBandDb"),
    clickBandDb: read("clickBandDb"),
  };
}
