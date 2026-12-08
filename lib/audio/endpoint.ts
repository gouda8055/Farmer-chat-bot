/**
 * Knows when the farmer has finished speaking, from the microphone level
 * (0..1, about ten readings a second). Used to stop recording by itself:
 *  - after some speech, 1.5 s of quiet ends the question;
 *  - if nobody speaks for 8 s, recording stops (the app then asks to repeat).
 */
export type EndpointState = "waiting" | "speaking" | "done" | "no_speech";

export type EndpointOptions = { speechLevel?: number; silenceMs?: number; noSpeechMs?: number; minSpeechMs?: number };

export function createEndpointer({ speechLevel = 0.08, silenceMs = 1500, noSpeechMs = 8000, minSpeechMs = 300 }: EndpointOptions = {}) {
  let started: number | null = null;
  let speechStart: number | null = null;
  let spokenMs = 0;
  let lastLoud: number | null = null;
  let last: number | null = null;
  let state: EndpointState = "waiting";

  return {
    /** Feed one level reading; returns what is happening now. */
    push(level: number, now: number): EndpointState {
      if (state === "done" || state === "no_speech") return state;
      started ??= now;
      if (level >= speechLevel) {
        if (lastLoud !== null && last !== null && lastLoud === last) spokenMs += now - last;
        speechStart ??= now;
        lastLoud = now;
      }
      last = now;
      if (spokenMs >= minSpeechMs) state = "speaking";
      if (state === "speaking" && lastLoud !== null && now - lastLoud >= silenceMs) state = "done";
      else if (state === "waiting" && now - started >= noSpeechMs) state = "no_speech";
      return state;
    },
  };
}
