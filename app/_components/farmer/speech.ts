"use client";

/**
 * Read-aloud audio from our server (which caches it), played through ONE shared
 * audio player. iPhones only allow sound that starts from a tap, so every tap that
 * leads to an answer calls unlockAudio(): the shared player plays a tiny silent
 * clip right away, and after that it may play the real answer when it arrives.
 */
const urls = new Map<string, string>();
let player: HTMLAudioElement | null = null;

// 0.05 s of silence (8 kHz mono WAV), so "unlocking" makes no sound.
const SILENCE =
  "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

export function sharedPlayer(): HTMLAudioElement {
  if (!player) {
    player = new Audio();
    player.preload = "auto";
  }
  return player;
}

/** Call inside a tap handler, before any waiting, so later playback is allowed. */
export function unlockAudio() {
  const p = sharedPlayer();
  if (!p.paused) return;
  p.src = SILENCE;
  p.play().catch(() => undefined);
}

export type SpeechRequest =
  | { session_id: string; answer_id: string }
  | { ui_key: string; language: string }
  | { weather: { place: string } | { lat: number; lon: number }; language: string; updated?: string };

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

/** Plays a clip on the shared player (call unlockAudio() first in the tap). */
export async function playSpeech(req: SpeechRequest): Promise<HTMLAudioElement> {
  const url = await speechUrl(req);
  const p = sharedPlayer();
  p.pause();
  p.src = url;
  await p.play();
  return p;
}

export function stopSpeech() {
  player?.pause();
}

export function sessionId(): string {
  let id = localStorage.getItem("fab_session");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("fab_session", id);
  }
  return id;
}
