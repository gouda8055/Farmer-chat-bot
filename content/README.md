# Farmer Bot — Knowledge Base Seed Data (DRAFT, Dec 2026)

This is the starting data the bot uses to answer questions: crop disease and pest
cards, government scheme cards, a pesticide registry, a Karnataka region pack, and
stub packs for other states. It was compiled from the two research reports.

**Nothing here is verified yet.** Every item has `status: "draft"` and
`last_verified: null`. The app must only answer from items an agronomist or curator
has reviewed and set to `published`.

## Folder layout

```
content/
  shared/                     ← applies to every state
    sources.json              48 sources (official portals, ICAR/UAS, gazette, papers)
    crops.json                21 crops with English + Kannada names and aliases
    disease_cards/            69 cards (one JSON file per card)
    scheme_cards_central.json 20 central schemes
    pesticide_registry.json   33 entries: banned, restricted, crop-use withdrawn, to-verify
  regions/
    ka/                       Karnataka (Kannada + English)
      region.json             helplines, 31 districts, mandis, weather/price sources, crop calendar
      scheme_cards.json       12 Karnataka schemes
      lexicon.json            79 local/dialect/transliterated terms → standard terms
      decision_trees.json     4 button-question trees (tur wilting, cotton, paddy, which crop)
      faq_items.json          16 ready Q&A with paraphrases
    mh/ ap/ tg/ tn/ up/       stub packs: language + national helplines + TODO checklist
  gold/
    gold_set_ka.json          40 sample test questions (16 marked critical)
```

## How complete the disease cards are

| Depth | Count | Meaning |
|---|---|---|
| `detailed` | 15 | Symptoms, cause and management (some with doses) from cited sources |
| `partial` | 11 | Symptoms + cultural practices; chemical part still TODO |
| `stub` | 43 | Name + one-line symptom only (general agronomy, not from a cited source) |

Priority detailed cards: tur (wilt, sterility mosaic, Phytophthora blight, pod borer),
cotton (pink bollworm, sucking pests), paddy (blast, BPH), jowar (shoot fly, charcoal rot),
chickpea (wilt, pod borer), maize (fall armyworm), chilli (black thrips), groundnut (leaf spot).

## Safety locks built into the data

1. **Every chemical is locked.** Each chemical entry has `cibrc_label_verified: false`
   and `pop_match_verified: false`. The validator must refuse to show any chemical until
   both are `true`, checked against the current CIB&RC "Major Uses of Pesticides" list
   and the UAS Package of Practices.
2. **Chemical fields marked `TODO`** must be filled from the UAS Package of Practices
   only. Do not fill them from AI output.
3. **Banned/blocked list** in `pesticide_registry.json` includes paraquat (banned
   22 Sep 2026), carbosulfan (draft ban), monocrotophos, dicofol, dinocap, methomyl and
   the 2023 crop-use withdrawals (e.g. mancozeb on jowar, oxyfluorfen on groundnut).
   Every card's `do_not` list repeats the key ones.
4. **Scheme conflicts are recorded**, not hidden. See each card's `conflicts` and
   `confidence` fields. Low-confidence or `uncertain` schemes (e.g. Raitha Vidya Nidhi,
   Ganga Kalyana) must be answered as "status unclear — please check".
5. **Kannada text is a draft** (`kn_status: "draft_needs_native_review"`). A native
   Kannada speaker should rewrite it into simple spoken Kannada before publishing.
6. **Research-only notes** (e.g. the SMD trial chemicals) sit in `notes`, never in
   `ipm.chemical`, so they can't reach an answer.

## Curation checklist (before setting anything to `published`)

- [ ] Agronomist checks symptoms, ETL and management against the current UAS Package of Practices
- [ ] Each chemical checked on CIB&RC for that exact crop + pest; set the two flags to true and record `cibrc_checked_on`
- [ ] Banned list re-checked on egazette.gov.in
- [ ] Scheme amounts, eligibility and status checked on the official portal; set `last_verified`
- [ ] Kannada reviewed by a native speaker
- [ ] Mandi names checked against the Agmarknet API spelling
- [ ] Gold set expanded with 300–500 real farmer questions

## Loading into the app

Prompt 3 of the build guide creates a seed script. Point it at this `content/`
folder. It should validate every file with the Zod schemas and load everything as
drafts. Small field-name differences between these files and the schemas can be
fixed by asking Claude Code to "adapt the seed script to these JSON files".
