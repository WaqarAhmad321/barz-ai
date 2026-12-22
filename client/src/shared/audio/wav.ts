const HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 3;
const MAX_24_BIT = 8_388_607;

// Mono 24-bit PCM WAV: headroom for quiet, unprocessed vocals and no encoder to depend on.
export function encodeWav24(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(HEADER_BYTES + dataBytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index));
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, 24, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = HEADER_BYTES;
  for (const sample of samples) {
    const value = Math.round(Math.max(-1, Math.min(1, sample)) * MAX_24_BIT);
    view.setUint8(offset, value & 0xff);
    view.setUint8(offset + 1, (value >> 8) & 0xff);
    view.setUint8(offset + 2, (value >> 16) & 0xff);
    offset += BYTES_PER_SAMPLE;
  }
  return buffer;
}

export function readSample24(view: DataView, index: number): number {
  const offset = HEADER_BYTES + index * BYTES_PER_SAMPLE;
  let value =
    view.getUint8(offset) | (view.getUint8(offset + 1) << 8) | (view.getUint8(offset + 2) << 16);
  if (value & 0x800000) {
    value -= 0x1000000;
  }
  return value / MAX_24_BIT;
}
