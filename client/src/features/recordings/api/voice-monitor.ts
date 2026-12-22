import { reverbImpulse } from "../lib/headphone-mix";

const REVERB_SECONDS = 1.6;

// The artist's own voice in the headphones, dry plus an optional reverb. It is a branch beside the
// capture, never in front of it, so the recorded file stays dry and at its own level.
export class VoiceMonitor {
  private readonly context: AudioContext;
  private readonly input: AudioNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private reverb: ConvolverNode | null = null;
  private listening = false;

  constructor(context: AudioContext, input: AudioNode) {
    this.context = context;
    this.input = input;
    this.dry = context.createGain();
    this.wet = context.createGain();
    this.dry.connect(context.destination);
    this.wet.connect(context.destination);
  }

  set(voiceGain: number, reverbGain: number): void {
    this.dry.gain.value = voiceGain;
    this.wet.gain.value = voiceGain * reverbGain;
    const wanted = voiceGain > 0;
    if (wanted && !this.listening) {
      this.reverb ??= this.createReverb();
      this.input.connect(this.dry);
      this.input.connect(this.reverb);
    } else if (!wanted && this.listening) {
      this.unplug();
    }
    this.listening = wanted;
  }

  close(): void {
    if (this.listening) {
      this.unplug();
      this.listening = false;
    }
    this.dry.disconnect();
    this.wet.disconnect();
    this.reverb?.disconnect();
  }

  private unplug(): void {
    this.input.disconnect(this.dry);
    if (this.reverb !== null) {
      this.input.disconnect(this.reverb);
    }
  }

  private createReverb(): ConvolverNode {
    const rate = this.context.sampleRate;
    const [left, right] = reverbImpulse(rate, REVERB_SECONDS);
    const impulse = this.context.createBuffer(2, left.length, rate);
    impulse.copyToChannel(left, 0);
    impulse.copyToChannel(right, 1);
    const reverb = this.context.createConvolver();
    reverb.buffer = impulse;
    reverb.connect(this.wet);
    return reverb;
  }
}
