# Phronesis — the plan

Decisions made while planning the rebuild (24 Sep 2026). This is the source of truth; when a decision changes, change it here.

## Who he is

**Tagline: Your car, understood.**

Phronesis is a JARVIS for your car: a calm, capable presence that is already there when you open the app, speaks first, notices problems before you do, and acts for you. He addresses you by your first name.

He is **not a figure**. There is no orb, face or avatar: **the interface is him**. His presence is a voice line at the bottom of the screen and a **horizon of light** that rises from the bottom and curves up the sides: soft white, lifting with your voice, while you speak; emerald, lifting with his, while he replies. No frame round the screen, nothing circling. His words materialize word by word in time with his voice and dissolve when he moves on; the screen assembles around what he is saying. No background photos: ambient light and fine grain only.

The four things that make him JARVIS, all in the first version:

1. **Proactive alerts** — he warns you before you ask.
2. **The holographic car** — he pulls up your car, highlights the part, and pins the finding to it.
3. **He acts** — finds and books garages, finds cars for sale, arranges inspections.
4. **Instant voice** — hands-free, interruptible, near-zero delay.

## Who he is for

- **Everyday drivers in Uganda first.** Android-first; mostly Japanese used imports (Premio, Allion, Harrier, Noah, Wish…), including pre-2008 cars on Japan's own diagnostic standard; mobile data is costly and patchy; garages are informal and reached by WhatsApp and phone; money moves by mobile money; prices in UGX.
- **Garages** are the second user: Phronesis is also a marketplace that gives them a booking system and sends them customers who are already diagnosed.
- **Later:** fleets, and carmakers — the long-term goal is Phronesis built into cars.

**Language:** English at launch, Luganda next. All copy goes through translation files from day one.

## Where he lives

Everywhere, one brain: web and phones now, Android Auto / CarPlay next, built into cars (Android Automotive) later. Car data comes from a Bluetooth OBD-II reader for now. Every screen is a thin client of the AI engine, and every screen works by voice first — a car screen allows almost nothing else.

## How he makes money

- **Commission** on bookings completed through Phronesis (first).
- **Garage subscription** once garages have seen results (later).
- **Driver Premium**, sold as prepaid periods (mobile money cannot auto-renew well).

| Free | Premium |
| --- | --- |
| Talk to him, voice and text | All proactive alerts |
| Diagnosis from what you say or show him | Live OBD data on the car |
| The 3D car with the finding pinned to it | Several cars |
| One car | Priority booking and price comparison across garages |
| Find and book garages (his single recommendation) | Car history report for resale |
| Basic service reminders | |
| Alerts for **critical** problems | |

Plans and prices are configuration, not code.

## The intro

The first time Phronesis opens, a one-tap gate (the Φ and "Tap to begin", so the browser allows sound) starts the full intro, about 8 s and skippable with a tap or Escape: a point of light becomes his horizon, draws the ring, swings upright and strikes, and the ring parts; the Φ becomes the O of PHRΦNESIS and "Your car, understood." appears; the name dissolves, the Φ returns to the centre, its stem melts into a square drop that falls onto his voice line, the room lights up, and he greets you. Every later launch plays a 2-second version: the Φ draws, strikes and drops. Sound: design #5 "Minimal", made from recordings (a quiet electric bed, one engine rev on the strike, a drip, a soft impact on the landing); later launches play only its ending. Reduced motion skips it.

## The app

**Three pages.** Everything happens in conversation on Home; nothing else gets a page.

1. **Onboarding** — he greets you, asks your name, and talks you through sign-up: phone number and SMS code (required for everyone), with "Continue with Google" as a shortcut that still asks for the number.
2. **Home** — him. He asks what you need; there is one journey, not separate ones for owners and buyers.
   - **A car problem:** he learns the car when it first matters — say it, photograph it, or pair an OBD reader (VIN). He asks follow-ups; the 3D car assembles and highlights the region; the finding is pinned beside it with how sure he is and how soon to act. Premium adds live OBD data.
   - **Getting it fixed:** he recommends **one** garage with his reasons (speciality, UGX estimate, distance, next slot) and asks to book. Free users can ask for others; Premium compares prices. Payment by mobile money through Phronesis.
   - **Buying a car:** he interviews you (budget, where and how you drive, what you like), recommends models that suit Uganda, finds real listings (Jiji, Japanese exporters) with his verdict on each, explains the car (engine, where it was built…), and arranges an inspection — OBD at the seller's, or a garage.
   - **Showing him:** a camera button beside the line takes a photo, records a sound (raw, so the knock survives noise suppression), records a video, or picks a file. He starts looking as soon as you add it (Gemini notes it down the way a mechanic would); you talk or just send, and he answers with it pinned above his words. Photos are shrunk to about 200 KB; videos and sounds up to a minute, 20 MB. Not kept after the conversation yet; marking the spot on the photo comes later.
   - **He acts (tools):** the chat model calls tools in the engine: remember_car (kept per account, shown under the header and in Account), show_finding (a card: the problem, how sure 1–5, how soon, a rough UGX cost, what it's based on, with the car and the area lit — a placeholder drawing until the car visuals get their own design pass), recommend_garage (one garage with his reason, estimate and first free slot; other times, other garages) and book_garage (only after a clear yes). Each tool also leaves a hidden note in the conversation so "book it" means that garage and time; anything in brackets is filtered from his words. Garages are **sample** ones for demonstrations until real garages join.
   - **Conversations are saved** per account and pick up where you left off within a day; "Start a new conversation" is in the transcript.
   - **His words** appear as live captions, one line at a time; the full transcript pulls up on demand.
3. **Account** — your cars, bookings, history, plan, appearance, voice, language, alerts.

**The garage app** is separate and deliberately ordinary: today's bookings, accept or decline, quotes, jobs, payouts — plus a WhatsApp message for every new booking. It is built for speed on a cheap Android phone, not for the JARVIS experience.

## Design

- **The shadcn preset `b5ptCtGbNj`, used fully:** style `base-sera` (square corners, uppercase tracked buttons and badges, uppercase Oxanium card titles, underline inputs), base colour `mist`, theme `emerald`, **Oxanium** headings, **Raleway** body, **Remix** icons, inverted-translucent menus.
- **Light and dark mode** everywhere, following the system by default.
- **One addition to the preset: `brand`**, the emerald used for text and his voice line. In light it is `primary`; in dark it is the preset's `chart-2`, because dark `primary` is too dim to read as text.
- **Logo:** the **cut Φ** mark (the first letter of φρόνησις: a wheel on its axle, an eye with its line of sight) and the **PHRΦNESIS** wordmark. Files and rules: [docs/brand](brand/README.md). Directions and variations: https://claude.ai/artifact/XEpTk8DEDdNq7bfjKm6C4G
- Mockups: https://claude.ai/artifact/2QpiRefPXZi5ppzGTD99Ge

## The AI

- **Model:** an open model, so it can be free to run and fine-tuned — **Qwen3.8-27B** (reads photos, uses tools) is the starting pick; a small **Gemma 4** could give an offline mode on phones later. The engine keeps the model behind one setting so it can be swapped for a hosted model when quality matters more than cost.
- **Running it (development):** OpenRouter, with your own Google AI Studio key connected (BYOK), so **Gemma 4 31B** runs on your free Google quota. Backups: Gemma 4 26B, then Qwen3.8 27B from the shared free pool, which is often busy. Moving to paid Qwen later is one line in `.env`.
- **Knowledge comes from retrieval first**: scraped facts (car specs, parts prices, garages, listings) live in Postgres with pgvector and are looked up per question. Fine-tuning is for narrow jobs once we have data.
- **R** cleans and analyses scraped data, builds price models and the test sets that measure whether he answers well.

## Architecture

```
PHRONESIS/
├─ frontend/
│  ├─ web/        Next.js — driver web app and garage app (shadcn preset)
│  ├─ mobile/     Expo — native Android and iPhone driver app (React Native Reusables, same preset)
│  └─ shared/     Design tokens, API client, shared types, copy
├─ backend/       TypeScript on Node (Hono) — auth, marketplace, payments, messaging, realtime, alerts
│  └─ database/migrations/   PostgreSQL + pgvector; the backend owns the schema
├─ ai-engine/     Python (FastAPI) — conversation, diagnosis, voice, vehicle, tools, knowledge
│  ├─ training/   fine-tuning and evaluation
│  └─ data/       R — scraping, cleaning, price models, training sets
├─ docker-compose.yml
└─ docs/
```

- **The engine is the only thing that talks to the model.** Web, phone, car and WhatsApp are all bodies of the same brain.
- **The backend is the only writer of the schema.** Migrations are plain SQL (dbmate), so no one language owns the database's shape.
- **R runs as scheduled batch jobs** that write to Postgres; it is never on the live path.
- **Runtimes:** Node 24 + pnpm, Python 3.12 + uv, R + renv, Docker Compose.

## Voice

- **Hearing you:** the phone's own speech recognition (the browser's on web) shows your words live while you talk. It mishears Ugandan English and car words, so what you say is also recorded (Opus, about 3 KB a second) and, when you finish, Gemini Flash-Lite hears the recording properly, told who is talking and what about (Premio, Ntinda, brake pads…). Its words replace the live guess; if it takes more than 6 seconds, the live words are used. Straight from Google with an AI Studio key (free tier); two models are asked at once and the first answer wins.
- **Patience:** he decides when you have finished, not the browser. He waits through pauses: 1 second of silence by default (Quick 0.6 s, Patient 2 s), 2.5 seconds when you stop mid-thought ("when…", "and", "um"). The light draws down as he gets ready; tapping the line sends at once; talking again before his first word takes the floor back.
- **Speaking:** Microsoft's "Andrew" neural voice via `msedge-tts` — free and natural, but an unofficial route to Microsoft's service, so the engine keeps the voice behind one setting.

## Deployed

Web on Vercel, backend and engine on Render (free tier, sleeps when idle), Postgres on Neon. See the README.

## To do

**Hologram**
- Done: the Hugging Face (TRELLIS.2) car shape shows in the hologram, local and deployed. The old boxy stand-in is never shown: a car with no shape of its own or its kind shows the Premio's (also while he doesn't know your car yet).
- Done: when someone hints at their car ("my Premio", "my car", or he saves a new one), its hologram opens straight away in its own shape, as a single "whole car" step (`home.tsx`). A hologram he's already showing stays. Done in the app, not by the model, so it never depends on him choosing a tool.
- Done: shapes for the Land Cruiser Prado (fourth generation) and the Hiace (fifth generation), made on 3 October, in Neon and on the site; four cars have a shape now (with the Premio T260 and Land Cruiser J70). A first batch took about 85 s per car and the free GPU time ran out after two, so expect only a few cars a day.
- Done (21 Oct): shapes for the Land Cruiser J200, Sienta (first generation), Tiguan (first generation) and Pajero (fourth generation), in Neon and on the site; eight cars have a shape now.
- Make shapes for more cars: re-run `pnpm car-shapes --limit 5` each day (230 generations still queued, the Hilux, Noah, Probox, Vitz, Sienta, Land Cruiser J200 and Pajero first), look at each, then copy the new `car_shape` rows to Neon and push the files in `frontend/web/public/cars/`.

**Knowledge retrieval (RAG)**
- Done: `knowledge_chunk` table (pgvector HNSW + full-text), articles cut by heading (`chunking.py`), EmbeddingGemma-300M run in the engine on ONNX/CPU (`embeddings.py`; free, no quota, 768 dimensions, the model's name stored on every vector), the indexer (`python -m uv run python -m phronesis.knowledge.index`, only what changed), hybrid meaning + words search merged by reciprocal rank fusion, and the `search_knowledge` tool. 83 articles, 1,996 passages indexed locally.
- Done: the embedding model (~200 MB) is baked into the engine's Docker image (no download on a Render cold start); the migration is applied to Neon and the articles indexed there.
- Done: retrieval eval (`pnpm eval:retrieval`; 35 questions + 2 known gaps in `ai-engine/evals/retrieval_cases.json`). First score: right article in the top 5 for 37/37 (100%), first for 29/37 (78%), MRR 0.87. Weak spots: "pulls to one side", "rough idle", "fuel economy", "rotten egg smell", and no turbo or brake booster article.
- Done: answer eval (`pnpm eval:answers`; in-process, calls the chat model so it uses quota; reports in `ai-engine/evals/results/answers-*.md`). It asks the 19 questions from `cases.json` and records which tools he used and which articles search gave him. First run: right cause 16/16, but he **searched the articles in only 5 of 16 symptom questions** and the cause he named was in those articles in only 2 of 16. The rest he answered from memory, so most of the RAG work isn't reaching his answers. Lookups (specs, fuel, prices) use the right tool 3/3.
- Done: the search now happens for him (`phronesis/conversation/recall.py`): for symptom and how/why questions (not price or spec lookups, not short replies like "yes"), the engine searches the articles before his first reply and puts the best 3 passages in his prompt; the `search_knowledge` tool stays for follow-ups. Answer eval after: searched 15/16 (was 5), grounded 12/16 (was 2), right cause 16/16 (one run of the knock question named the symptom, not a cause, so it varies run to run), lookups 3/3. Replies stay spoken, 14 to 46 words, one question. Cost: about 0.45 s per symptom question (plus the reranker if turned on). The gate is a word list, so odd phrasings may skip the search.
- Done: 34 more Wikipedia articles (turbo, intercooler, brake booster, master cylinder, torque converter, exhaust and EGR, diesel, hybrids and more; 116 in all), loaded and indexed locally and on Neon with `Rscript scripts/refresh_knowledge.R` (R now takes the exported `DATABASE_URL`, so it can point at Neon). Eval is now 43 questions: top 5 for 41 (95%), first for 30 (70%), MRR 0.79. The bigger diesel, exhaust and fuel-tank articles now outrank the narrow ones for "much more fuel than before" and "rotten egg smell", which are still misses.
- Built, off by default: a reranker (`phronesis/reranker.py`, MiniLM cross-encoder, 8-bit ONNX on CPU, ~25 MB, baked into the engine image). With `RERANKER_ENABLED=true` search takes the best 20 passages and keeps the best few by how well they answer the question; if it can't run, search keeps its own order. Eval with it on: first for 35/43 (81%, was 70%), MRR 0.87 (was 0.79), top 5 still 41/43; "rotten egg smell" fixed. Cost: about 1.5–2 seconds more per search on this laptop (0.45 s without), and likely more on a small Render instance, so it stays off until we measure it there. Smaller (10 passages, 192 tokens) was faster but worse (77%). Tried and dropped: capping passages per article, and matching any query word (it pushed good answers out). Still missing: "much more fuel than before" and "engine cranks but won't start" (they need diagnosis notes).
- Done: 16 diagnosis notes of our own (`ai-engine/data/knowledge/diagnosis.md`, loaded with `python -m uv run python -m phronesis.knowledge.notes`, then the indexer): pulls to one side, shakes, overheating, misfires, cranks but won't start, fuel use, smoke colours, rotten eggs, clunks, brakes, gearbox, battery, AC, check engine light, oil light, heavy steering. Each has likely causes, how urgent, what to check, Kampala specifics and the one question to ask. Written by Claude, **not yet reviewed by a mechanic, and with no UGX prices** (I can't verify local prices). Eval with them, reranker off: 53 questions, top 5 for 53 (100%), first for 45 (85%), MRR 0.91. Note: I widened four cases to accept a legitimate answer after seeing the misses, so this score is friendlier than the 43-question one.
- To do (needs a mechanic): check every diagnosis note (causes, urgency, local parts), add UGX price ranges, and add notes per model and generation (the Premio, Allion, Harrier, Noah, Wish, Ipsum). Then more notes: hesitation and loss of power, vibration at idle, wheel bearings, hybrid battery warnings.
- Later: switch the reranker on (`RERANKER_ENABLED=true`) once its delay is measured on Render; case memory from real booking outcomes; a fine-tuned embedder and reranker (also for Luganda, which no off-the-shelf model covers well); a fine-tuned small model for narrow jobs and offline use; Qdrant only past tens of millions of vectors. Prices, specs and garages stay exact SQL tools, never embedded.

- Done (4 October): the deployed engine crashed on every search. EmbeddingGemma needs about 520–580 MB of memory and Render's free engine has 512 MB, so the first symptom question killed it and the app said "I can't reach my thinking". Embeddings are now a setting (`EMBEDDING_PROVIDER`): `gemini` (Google's `gemini-embedding-001`, 768 dimensions, the default), `huggingface` (hosted EmbeddingGemma; tried and dropped, its vectors differ from the local model's and search got worse: first 64%, top 5 81%) or `local` (ONNX in the engine, the best scores, needs ~600 MB). Search is words-only until the vectors exist.
- Done (12 October): back to EmbeddingGemma in the engine (`EMBEDDING_PROVIDER=local`, the default again), no re-embedding needed. The memory spike was never the model: parsing its 20 MB `tokenizer.json` briefly took ~350 MB. It now reads the 4.7 MB SentencePiece `tokenizer.model` (same tokens on every passage, vectors match the stored ones at cosine 0.9998+), and the whole engine peaks at 267 MB in Linux under a hard 512 MB limit. Retrieval on Neon's 132 documents: first 85%, top 5 100%, MRR 0.91, the baseline. The Gemini re-embedding is dropped.
- To do: deploy the engine; make sure Render's `EMBEDDING_PROVIDER` is unset or `local`. The local database is behind Neon (99 documents to 132).
- Done (12 October): voice and model outages. Microsoft moved edge-tts voices to api.msedgeservices.com (patched in `voice/tts.py` until edge-tts ships it). OpenRouter refused every chat (402) because no `max_tokens` was sent and the credit was low; replies are now capped (`MODEL_MAX_TOKENS`, 1500). A model can name its provider (`google:gemma-4-26b-a4b-it` is Gemma free from Google AI Studio). Google's free Gemma is the last fallback, not the main model: 7–34 s to the first word (its reasoning can't be switched off), a few turns a minute, and the 31B failed most requests. OpenRouter's Gemma 31B starts in ~1.3 s at ~$0.0003 a round.
- Done (13 Oct): engine v2 step 2. Mistral Small 4 is the main model, chosen by the conversation eval on 14 Oct (fallbacks Mistral Large 3, Gemma 4 31B on OpenRouter, Gemma 4 26B on Google), in the new engine layout; see docs/ENGINE-V2.md for the eval.
- Done (14 Oct): engine v2 step 3. Voxtral speaks (new default voice Oliver; Microsoft's voices stay, each service the other's backup) and hears first (about half a second; Gemini after it). Still to do: record real Ugandan English clips for `evals/run_hearing.py`.
- Done (14 Oct): engine v2 step 4, the knowledge graph (kg_node, kg_edge in Postgres; `python -m phronesis.knowledge.graph.build`). Built and measured; its facts don't improve his first answers yet, so they go to his search tool only (docs/ENGINE-V2.md). Deployed to Neon on 21 Oct (migration applied, built with `--consolidate`): 2,483 nodes (809 parts, 427 faults, 160 repairs, 122 symptoms, 113 systems, plus the car tables) and 4,544 links. Neon drops a connection left idle during the long judging, so consolidation takes a fresh one per step; `--join-kinds part` re-runs one kind.
- To do: on Render set `MISTRAL_API_KEY`, `MODEL_PROVIDER=mistral`, `MODEL_NAME=mistral-small-2603` and `FALLBACK_MODELS=mistral-large-2512,openrouter:google/gemma-4-31b-it,google:gemma-4-26b-a4b-it`; top up OpenRouter credit for the Gemma fallback.

**Stage demo (`/demo`)**: a hidden page where Phronesis co-presents with Noah on stage and answers the audience. Runs on Noah's laptop (no cold starts, local embeddings). Mocked up and agreed on 4 October.
- One full-screen hologram scene, no panels: a particle field that reshapes for what he's doing (idle, listening, thinking, searching his memory, explaining a process, talking about himself, the car), with his captions and the current audience question floating over it. Random variations so no two answers look the same.
- 1. The page: presence, captions, his voice; listening for the wake word "Phronesis", and a presentation clicker or the keyboard as push-to-talk and interrupt.
- 2. Stage persona: he knows he's co-presenting, keeps it short and casual, and answers about himself from a "who I am and how I'm built" note.
- 3. Scenes he cues while he talks (pipeline, layers, memory, car), with the real passages he found pulled out of the cloud.
- 4. Audience questions: a QR code to phones (sent through the deployed backend, so they reach the laptop), Noah repeating them, or a roaming mic.
- 5. Rehearsal: a warm-up check, a fallback line if the network stalls, wake-word tuning in a noisy room.

**Before launch** (none of this is done yet)
- Mechanic review of the diagnosis notes, with UGX price ranges (above). Nothing he says about cause, urgency or cost has been checked by a Ugandan mechanic.
- Sign-in codes by WhatsApp, SMS as the backup (see Open decisions). Today they print in the backend log.
- Publish the Google sign-in app (it is in testing mode, so only listed test accounts can sign in). Postponed for now.
- Always-on hosting: the Render free tier sleeps when idle, so the first request after a pause waits for a cold start. Decide on a paid instance, which would also let us switch the reranker on.
- Real garages: he must only recommend garages we have verified, with real prices and opening times.
- Phone: the Android app or an installable web app (PWA), and testing on the cheap phones and slow connections people here use.
- Legal and privacy: terms, a privacy policy, and what we keep of voice, photos and conversations.
- Limits and cost: quotas per person for the chat model, speech and photos, so one user cannot use up the free tiers.
- Monitoring and backups: error alerts, and a tested restore of the Neon database.
- A security pass: sign-in, the backend and engine endpoints, and uploaded files.

**Later**
- Proactive alerts (service due, a booking to confirm), live OBD from the car, payments and Premium, a buying flow, Luganda.

## Open decisions

- Payment provider for collection and payout (Flutterwave, Pesapal, or MTN MoMo and Airtel Money directly).
- Sign-in codes: from Phronesis' official number, **+256 784 695 549** — WhatsApp first (Business Cloud API, authentication template), SMS as the backup (e.g. Africa's Talking). Until then codes print in the backend log.
