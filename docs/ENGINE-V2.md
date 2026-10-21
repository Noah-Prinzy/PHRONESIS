# Engine v2: Mistral, a knowledge graph, Voxtral

The plan for rebuilding `ai-engine` from scratch. Written 13 October 2026.

## What stays the same

The engine's six endpoints (`/health`, `/chat`, `/summarize`, `/speak`, `/transcribe`,
`/observe`) and the events `/chat` streams keep their exact shape. The backend, the web app
and the `/demo` stage don't change. Everything behind those endpoints is rewritten.

Before the rewrite starts, the current engine is committed and tagged `engine-v1`. That's
the version to roll back to if v2 isn't better.

## Measured on 13 October (stage prompt, ~4,600 tokens in)

| Model | First word | Notes |
|---|---|---|
| `mistral-large-latest` | 0.8–0.9 s | Didn't look anything up for "My car shakes at idle" |
| `mistral-medium-latest` | 1.4–1.7 s | Slowest of the four |
| `mistral-small-latest` | 0.6–1.2 s | Searched for the symptom question |
| `ministral-8b-latest` | 0.6–1.1 s | Searched and showed a hologram for the symptom question |
| `google/gemma-4-31b-it` (OpenRouter, today) | 0.9–2.8 s | |

The key can fine-tune Ministral 3B, 8B and 14B, and Mistral Large. Voxtral TTS
(`voxtral-mini-tts`) and live transcription (`voxtral-mini-transcribe-realtime`) are both
available on the same key.

### The answer eval (`evals/run_answers.py --model`, 19 questions, 13 October)

| Model | Grounded | Right | Right tool | One question | First word (median) |
|---|---|---|---|---|---|
| Gemma 4 31B (OpenRouter, v1) | 12/16 | 15/16 | 3/3 | 18/19 | 3.4 s |
| **Mistral Large 3** (`mistral-large-2512`) | **13/16** | **15/16** | 3/3 | 18/19 | **2.1 s** |
| Mistral Small 4 (`mistral-small-2603`) | 13/16 | 15/16 | 3/3 | 19/19 | 2.1 s |
| Mistral Medium 3.5 | 13/16 | 15/16 | 3/3 | 19/19 | 3.5 s |
| Mistral Large 4 | 9/16 | 9/16 | 3/3 | 19/19 | 31 s (7 empty answers) |

These single questions can't separate Large 3 from Small 4; the conversation eval below decides. Large 4 isn't usable for him yet (it said nothing to 7 of
19 questions). On the stage, warm, he starts speaking in 1.2–2.3 s.

### The conversation eval (`evals/run_conversations.py`, 7 conversations, 14 October)

Booking a garage from a diagnosis, remembering the car, follow-ups about the same model,
holding back when nothing's wrong, staying firm about danger, and the stage.

| Model | Conversations fully right | Turns fully right | First word (median) | Requests a minute (our plan) |
|---|---|---|---|---|
| **Mistral Small 4** | 11/14 (last two runs) | 35/38 | 1.7–2.2 s | 100 |
| Mistral Large 3 (paced to its limit) | 10/14 | 34/38 | 2.7–3.2 s | 15 |
| Mistral Medium 3.5 | 5/7 | 14/19 | 3.0 s | |

**Small 4 is the main model.** It ties Large 3 on quality, starts sooner, and Large 3 is
limited to 15 requests a minute, which a stage with an audience exceeds (unpaced, 4 of its 19
turns were refused). The eval also found, and the engine now fixes, that every model skipped
saving the car when it came with a problem, and that he never named audience members on stage.

## 1. Models

The chain of models, each tried when the one before fails before saying anything:

1. **`mistral-small-2603`** (Mistral Small 4, Mistral's API): the main model.
2. **`mistral-large-2512`** (Mistral Large 3, Mistral's API): for when Small is busy.
3. **`google/gemma-4-31b-it`** (OpenRouter): covers Mistral being down. It needs OpenRouter credit.
4. **`google:gemma-4-26b-a4b-it`** (Google AI Studio, free): the last resort.

Each step is one setting (`MODEL_NAME`, `FALLBACK_MODELS`). Once a fine-tuned Ministral
(section 4) matches Large on the evals, it becomes number 1.

He also needs to learn he's built on Mistral: the persona's "how I'm built" note and the stage
cues (the brain hologram says "Gemma 4 · 31B") will be updated.

## 2. GraphRAG: a knowledge graph in Postgres

Today he searches text passages (vectors plus keywords) and uses separate lookup tools. A
graph links the facts together, so one question can follow a chain:

> "My 2008 Premio shakes at idle" → Premio T260 → engine 1ZZ-FE / 2ZR-FE → that engine's
> known faults → the faults that cause *rough idle* (engine mounts, spark plugs, idle valve)
> → the part on the hologram → the repair → a garage with that skill.

**Where it lives:** two new Postgres tables, `kg_node` and `kg_edge`, in the database we already
have (Neon in production). A node gets an EmbeddingGemma vector so it can be found by meaning;
walking the edges is a recursive SQL query. There's no new database to host or pay for, and it
fits the 512 MB engine.

**What's in it:**

| Nodes | Edges |
|---|---|
| make, model, generation, engine | model → generation → engine (from `car_generation`) |
| part, system | part → part of → system |
| symptom, fault | symptom → can mean → fault; fault → involves → part |
| repair, skill | fault → fixed by → repair → needs → skill (→ garages) |
| passage (a `knowledge_chunk`) | passage → mentions → any node (the source of every fact) |

- **From tables we already have** (exact, and free): makes, models, generations, engines,
  fuel figures, prices, garage skills.
- **From the articles**: Mistral Small reads each `knowledge_chunk` and extracts the parts,
  symptoms, faults and repairs it states, into a fixed schema. Every edge keeps the passage it
  came from, so he can only say what a source says. Mistral's batch API halves the cost; about
  1,000 chunks is well under a dollar. This is where Mistral speeds up the work.
- **Kept up to date:** the extraction re-runs only for new or changed chunks, after each
  data run.

**How he uses it:** `search_knowledge` becomes graph-aware.
1. Find the starting nodes: names and aliases ("1ZZ", "Premio"), plus the nearest by meaning.
2. Walk one or two hops, preferring edges with more sources.
3. Return the linked facts with the passages behind them.

His tool list shrinks, because `car_facts`, `part_knowledge` and the search fold into one
lookup. Part nodes map onto the hologram's focus areas, so `show_hologram` points at the right
place.

**Proving it's better:** the current search has an eval (searched 15/16, grounded 12/16).
1. Extend it to about 50 questions, including chain questions like the Premio example.
2. Run the graph and the current hybrid search on the same questions.
3. The graph goes in only if it scores higher on both.

That comparison is the evidence for the supervisor.

## 3. Voice: Voxtral

- **Speaking:** `voxtral-mini-tts`, with edge-tts kept as the fallback. It streams, so he
  starts talking sooner. It can clone a voice from a few seconds of audio; a Ugandan voice
  needs the speaker's written consent.
- **Hearing:** `voxtral-mini-transcribe-realtime`, with Gemini Flash-Lite as the fallback.
  Realtime transcription can follow you while you talk instead of after you stop. It's
  compared with Gemini on your own recordings of Ugandan English and car words before it
  becomes the main one.
- **Photos and car sounds** (`/observe`) stay on Gemini for now. Mistral Large can see photos
  but not hear sounds; we'll test it later.

## 4. Fine-tuning

**The data we have won't make a good fine-tune.** The 616 examples in `ai-engine/training` are
Wikipedia paragraphs pasted in as his answers:

- Trained on them, he would talk like an encyclopedia.
- He'd memorise this month's prices.
- None of the examples show him using his tools.

**What to train instead:** *how* he behaves, not facts (the facts stay in the graph).
- Short spoken answers, his manner, Ugandan context.
- Asking before diagnosing.
- Looking things up before stating facts.
- Showing the hologram as he explains.

**How:**
1. Write a few hundred conversations: Mistral Large plays him, with the graph and tools
   available, starting from realistic questions (symptoms, prices, "which car should I buy").
2. Keep only the ones that pass the evals and a read-through.
3. Fine-tune `ministral-8b` or `ministral-14b` on Mistral's fine-tuning service. It serves the
   tuned model on the same API.
4. Later, add real (anonymised) conversations from the app.

**What it gains:** a small tuned model doesn't need the 4,600-token persona sent every time,
so each round is much cheaper and as fast as or faster than Large. It replaces Large only
after it matches Large on the evals.

## 5. Car holograms

Mistral can't make 3D shapes. The limit is TRELLIS.2's free daily GPU time on Hugging Face,
and `pnpm car-shapes` already stops when the time runs out and carries on the next day. Two
improvements:

- **Run it daily, automatically:** a Windows scheduled task runs `pnpm car-shapes` each
  morning. It's a plain script, so no AI session is needed. The laptop and Docker must be on.
- **Check the photos first:** before spending GPU time, Ministral (it can see) checks each
  photo: is the whole car visible from the side or three-quarters, and is it the right body?
  Bad photos are skipped. That's how the Fielder ended up with a Corolla saloon's shape.

A Hugging Face PRO account gives several times more free GPU time each day, if it needs to go
faster.

## New engine layout

```
ai-engine/phronesis/
  app.py              FastAPI: the same six endpoints
  config.py
  llm/                providers (mistral, openrouter, google), the fallback chain, streaming
  brain/              persona, the turn loop (tools, rounds), memory, summaries
  knowledge/
    embeddings.py     EmbeddingGemma, local (kept: it works and fits)
    search.py         vector + keyword passages
    graph/            build (tables + extraction), store, retrieve
  tools/              prices, graph lookup, hologram, finding, garages, booking
  voice/              speak (Voxtral -> edge-tts), hear (Voxtral -> Gemini)
  senses/             photos and sounds (Gemini)
ai-engine/evals/      the question sets and the scorer, run against any model or search
ai-engine/training/   dataset generation and fine-tune jobs
```

## Order

1. **Done, 13 October. Freeze v1:** commit everything outstanding and tag `engine-v1`. Record a
   baseline on the evals with Gemma.
2. **Done, 13 October. Skeleton:** the new layout, the Mistral provider and the fallback chain, with the tools
   carried over. Contract tests check every endpoint still answers as before. Run the evals
   with Mistral Large and Small, and tune the persona until he looks things up.
3. **Done, 14 October. Voice:** Voxtral speaking and hearing, with fallbacks.
   - Speaking: Voxtral has 10 preset voices (American Paul, British Oliver and Jane) and no
     African accents, so Oliver (British, calm) is the new default and Paul is added; the
     Kenyan, Tanzanian, Nigerian and South African voices stay Microsoft's. Each voice's backup
     is on the other service (edge-tts rate-limited us twice while testing). About 1.4-3 s a
     sentence, like Microsoft.
   - Hearing: Voxtral transcription (`voxtral-mini-2602`, primed with up to 100 single words:
     place names and car words) in about 0.5-0.8 s, Gemini after it if it fails. On clean
     speech it's word-perfect; Ugandan English is still to be measured with
     `evals/run_hearing.py` on real recordings (put them in `evals/hearing/`, git-ignored).
4. **Built, 14 October. Graph:** tables, building it from the existing tables, extraction from
   the articles, the graph-aware lookup, then the eval comparison.
   - Built: 2,092 passages' worth of knowledge read by Mistral Small (the diagnosis notes and
     part articles, 1,348 passages, about $1), plus the car tables: 594 parts, 337 faults, 125
     repairs, 121 symptoms, 71 systems, 369 generations, 355 engines. Links: 339 symptom ->
     fault, 478 fault -> part, 339 fault -> repair, 111 fault -> fault, each with its passage
     and quote. A link whose quote isn't in the passage is dropped.
   - One thing, one node: the model is shown the existing names nearest each passage and reuses
     them (closeness in meaning alone can't tell "AC blows warm air" from "low refrigerant").
     Some symptoms are still split ("squealing brakes", "squeal when braking").
   - Finding where to start: from the nodes stated in the passages the search found, plus names
     in the question; meaning alone put the right symptom fourth or fifth.
   - Results (`evals/run_graph.py --answers`, 28 questions): what he's handed has the cause
     25/28 with the graph (24 without) and the fix 11/12 (10). But his answers did not improve:
     he named the cause 22/28 either way, and the fix only 4/12 with the graph's facts in his
     prompt against 9/12 without. Ten facts crowd out the passages, and coarse facts lose
     nuance (fast clicking means a weak battery; the facts pointed at the starter).
   - So the facts are kept out of the passages looked up before he answers
     (`GRAPH_IN_PROMPT=false`), and given to him when he searches mid-conversation
     (search_knowledge).
   - Merging same-meaning names: a model proposes groups among close names, then Mistral Large
     checks every join alone, yes or no (proposals alone were wrong about a third of the time).
     With 4 sharper facts the fix was named 7/12 (9/12 without), still not better, so they stay
     out of his prompt.
   - 21 Oct, on Neon's graph (2,483 nodes): the facts before his first answer are now the one
     symptom the question describes (if a symptom node is within 0.46 in meaning; hissing and
     ticking have none and get nothing) and its possible causes, each with its fix and what it
     leads to, listed as not in order of likelihood (`retrieve.causes`). The old facts were often
     about the wrong symptom (AC facts for overheating, brake squeal for a belt squeal).
     The eval was also wrong: replies asked back to back come out nearly the same, so asking
     all "without" then all "with" measured the moment (one question went 3/3 to 0/3 with an
     identical prompt). It now alternates the two, counts empty replies, and its baseline is
     production (graph on for the search tool, off in the prompt). 28 questions, 4 times each:
     cause named 96/112 without the facts, 93/112 with; fix 39/48 both. Neutral, no longer
     harmful, but no gain: the three passages already hold the cause in 24/28 and the fix in
     10/12, so the graph adds little the passages lack. `GRAPH_IN_PROMPT` stays off.
     What did improve his first answers: he left out the fix even when asked ("what's the
     fix?"), because his instructions said cause then one question; now he answers that too
     (fix named 31/48 → 39/48, replies 28 → 34 words on average). And about 1 reply in 60 came
     back silent (the model ended without a word); he's now asked again once.
   - Later on 21 Oct: four diagnosis notes for the gaps (hissing, ticking, clicking when turning,
     squealing engine), indexed and extracted on Neon. The passages now hold the cause for 28/28
     (was 24) and he named it 108/112 (was 96). Graph facts in the prompt still don't add to
     that (cause 108 without, 106 with; fix 40/48 without, 37/48 with), so they stay off. One
     silent reply came from Mistral writing a tool call as text ("show_hologram {...}"); the
     retry caught it.
   - Where the graph does pay: shared engines. car_facts now follows car -> generation -> engine
     -> other cars (exact, from the car tables), most-sold first: a 2010 Premio's 1NZ-FE is also
     in the Fielder, Vitz, Sienta, IST, Probox... which is which engine parts fit, and where to
     look for them at Kisekka. Next: merge split symptoms, fewer and sharper facts, and use the graph
     where a chain matters: fault -> repair -> garage skill for recommend_garage, and part ->
     place on the car for the hologram.
5. **Fine-tune:** generate the dataset, fine-tune Ministral, compare.
6. **Deploy:** migrate Neon (graph tables), set Render's variables (`MISTRAL_API_KEY`,
   `MODEL_NAME`, `FALLBACK_MODELS`), and update the stage cues.

Car holograms run alongside, because they don't touch the engine.
