"use client";

/** Fetches read-aloud audio from our server (which caches it) and plays one clip at a time. */
let current: HTMLAudioElement | null = null;
const urls = new Map<string, string>();

export type SpeechRequest = { session_id: string; answer_id: string } | { ui_key: string; language: string };

export async function speechUrl(req: SpeechRequest): Promise<string> {
  const key = JSON.stringify(req);
  const hit = urls.get(key);
  if (hit) return hit;
  const res = await fetch("/api/voice/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("audio/")) throw new Error(`tts ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  urls.set(key, url);
  return url;
}

/** Plays a clip (stopping any other); resolves when playback starts. */
export async function playSpeech(req: SpeechRequest): Promise<HTMLAudioElement> {
  stopSpeech();
  const audio = new Audio(await speechUrl(req));
  current = audio;
  await audio.play();
  return audio;
}

export function stopSpeech() {
  current?.pause();
  current = null;
}

export function sessionId(): string {
  let id = localStorage.getItem("fab_session");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("fab_session", id);
  }
  return id;
}
