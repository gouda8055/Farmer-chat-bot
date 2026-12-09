# Farmer Advisory Bot — Project Rules

## What this is
A voice-first, multilingual farmer advisory WEB app (mobile browser / PWA).
Farmers mainly speak and hear answers; text is shown too. Covers crop
diseases/pests, government schemes, mandi prices, weather.
States/languages are "region packs" (config + content), never hard-coded.

## The owner
Not a programmer. Explain every change in plain language, keep steps small,
and say exactly how to test each change.

## Stack
Next.js (App Router) + TypeScript strict + Tailwind on Vercel.
Supabase: Postgres, pgvector, full-text, Storage, Auth (admins only).
Zod for schemas, Vitest for tests. All AI (STT, TTS, LLM, embeddings) only
through adapters in lib/providers/ — Sarvam first, others swappable by env var.

## NON-NEGOTIABLE SAFETY RULES
1. AI must never generate pesticide names, doses, ₹ amounts, dates or
   eligibility. These come ONLY from published database cards.
2. A chemical is shown only if pesticide_registry allows it for that exact
   crop + pest and it is not banned, restricted or draft-banned.
3. Every answer carries source card id(s), source name, last_verified date.
4. Chemical answers end with the safety line (read label, protective gear,
   confirm with local agriculture office/KVK/Kisan Call Centre 1800-180-1551).
5. Unsure → say so and escalate. Never guess.
6. Only status = "published" cards are used in answers.
7. Never imply this is a government service. No political content.

## Voice rules
- Answers must work when only heard: short sentences, numbers in words,
  no tables or URLs read aloud. Spoken reply ≤ 400 characters.
- Record in browser as 16 kHz mono WAV, max 30 s.
- Always show "You said: …" with an edit option.
- Low confidence/empty transcript → ask to repeat + big fallback buttons.
- Cache TTS audio by hash(text + language + voice); never pay twice.
- Delete raw recordings after 90 days unless consent says otherwise.

## Answer ladder (lib/ladder/)
L0 normalise → L1 rules → L2 intent+entities → L3 FAQ match → L4 card
lookup → L5 decision tree → L6 retrieval + constrained LLM → L7 validators
→ L8 escalation. Every answer records its level and a trace.
When no published card fits, L6 shows Sarvam's short general advice (owner's
decision, 6 Dec 2026), titled "General advice", ending with a plain line giving the
Kisan Call Centre number (owner removed the "not checked by experts" wording, 8 Dec 2026,
and the "for your field, confirm with…" warning, 9 Dec 2026). Its source "Sarvam AI general
advice" is kept in the answer record for admins but not shown to farmers (owner, 9 Dec 2026).
The bot calls itself "Raitha Mitra" (ರೈತ ಮಿತ್ರ) when asked who it is (owner's decision, 9 Dec 2026;
the app is also named Raitha Mitra, with no government look). The screens no longer
show the "This is not a government service" line (owner, 9 Dec 2026); the bot still says
so when asked who it is.
It is discarded if it names a chemical, dose, ₹ amount, date, phone number or
web address; unknown schemes get the scheme list, never AI eligibility.

Weather (owner's decision, 9 Dec 2026): Open-Meteo model forecast on the Weather
screen, labelled as a model forecast with its update time. Numbers come only from
the forecast; the farming tip is one of a few fixed sentences picked by rules
(lib/weather/). District locations live in content/regions/<code>/districts.json.

## Security & privacy
Secrets only in .env.local / Vercel env. Never expose service-role keys
to the browser. RLS on every table. Hash any identifiers with a salt.
Collect minimum data; honour deletion requests (DPDP Act 2023).
Exception (owner's decision, 7 Dec 2026): for testing, the real IP of each
question is kept in request_ips for 7 days, then wiped automatically; only
admins can read it (admin "Questions asked" page).

## Folders
app/, app/api/, lib/ladder/, lib/providers/, lib/db/,
content/regions/<code>/, content/gold/, supabase/migrations/, tests/

## Working style
One feature at a time. Run typecheck + tests before saying done.
Tests for every ladder step and validator. DB changes only via migrations.
Never delete data or migrations without asking.
