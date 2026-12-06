/**
 * Small, dependency-free WAV helpers (used in the browser to make the
 * 16 kHz mono recording, and on the server to check what was uploaded).
 */
export const TARGET_RATE = 16_000;
export const MAX_SECONDS = 30;

/** Average neighbouring samples down to `to` Hz (simple, good enough for speech). */
export function downsample(input: Float32Array, from: number, to = TARGET_RATE): Float32Array {
  if (from === to) return input;
  if (from < to) throw new Error("Cannot raise the sample rate");
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/** Mono 16-bit PCM WAV file bytes. */
export function encodeWav(samples: Float32Array, rate = TARGET_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); // bytes per second
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

export type WavInfo = { rate: number; channels: number; bits: number; seconds: number };

/** Reads a WAV header; null when the bytes are not a plain PCM WAV file. */
export function parseWavHeader(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 44) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (text(0) !== "RIFF" || text(8) !== "WAVE") return null;
  let at = 12;
  let fmt: { rate: number; channels: number; bits: number; format: number } | null = null;
  while (at + 8 <= bytes.length) {
    const id = text(at);
    const size = v.getUint32(at + 4, true);
    if (id === "fmt " && at + 24 <= bytes.length) {
      fmt = { format: v.getUint16(at + 8, true), channels: v.getUint16(at + 10, true), rate: v.getUint32(at + 12, true), bits: v.getUint16(at + 22, true) };
    } else if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.rate === 0 || fmt.channels === 0 || fmt.bits === 0) return null;
      const dataBytes = Math.min(size, bytes.length - at - 8);
      return { rate: fmt.rate, channels: fmt.channels, bits: fmt.bits, seconds: dataBytes / (fmt.rate * fmt.channels * (fmt.bits / 8)) };
    }
    at += 8 + size + (size % 2);
  }
  return null;
}
