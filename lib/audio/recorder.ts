/**
 * Browser microphone recorder: 16 kHz mono WAV, stops by itself after 30 s.
 * Nothing is uploaded or kept here; the caller decides what to do with the WAV.
 */
import { downsample, encodeWav, MAX_SECONDS, TARGET_RATE } from "./wav";

export type Recording = { stop(): Promise<Uint8Array>; cancel(): void };

export async function startRecording(opts: { onLevel?: (level: number) => void; onAutoStop?: () => void } = {}): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  // Some phones start the audio engine paused; ask it to run.
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is old but works on every phone browser we care about.
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let length = 0;
  const maxLength = ctx.sampleRate * MAX_SECONDS;
  let done = false;

  node.onaudioprocess = (e) => {
    if (done) return;
    const data = new Float32Array(e.inputBuffer.getChannelData(0));
    chunks.push(data);
    length += data.length;
    if (opts.onLevel) {
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      opts.onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
    }
    if (length >= maxLength) opts.onAutoStop?.();
  };
  source.connect(node);
  node.connect(ctx.destination);

  const close = () => {
    done = true;
    node.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    async stop() {
      if (done) return new Uint8Array();
      const rate = ctx.sampleRate;
      close();
      const all = new Float32Array(Math.min(length, maxLength));
      let at = 0;
      for (const c of chunks) {
        if (at >= all.length) break;
        const part = c.subarray(0, all.length - at);
        all.set(part, at);
        at += part.length;
      }
      return encodeWav(downsample(all, rate, TARGET_RATE), TARGET_RATE);
    },
    cancel: close,
  };
}
