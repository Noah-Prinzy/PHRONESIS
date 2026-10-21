# Conversation and agency: plan (21 October 2026)

Goal: Phronesis receives what a driver says, however it's said, and answers smoothly, like a good
Kampala mechanic who knows your car; and he does things for you beyond answering. Noah asked for
all of: diagnosing like a mechanic, natural voice back-and-forth, remembering and following up,
real Ugandan speech, and the four agentic features (follow-through, errands, garage go-between,
maintenance plan).

Rule for every step: measure first, change, measure again; a change goes in only if it scores
better. Anything that messages a third party or acts in someone's name asks them first.

## Where he is (21 Oct)

- Voice both ways (Voxtral, Microsoft voices as backup), interruptible, first words ~1.7 s.
- Short spoken replies, one question a turn, cause first, the fix when asked.
- 9 tools: prices, specs, parts knowledge, articles, hologram, finding, remember car,
  recommend garage, book garage (with phone confirmation).
- Memory: a summary per past conversation; his car.
- Conversation eval: 7 scripted conversations, 5/7 fully right (14 Oct).

## Phase 1: a driver to test him against (first, everything else is measured with it)

A simulated driver: Mistral Large plays a Kampala driver from a persona card (car, problem,
manner: vague, impatient, rambling, mixing in Luganda and Ugandan English, interrupting,
changing their mind) and talks to him for up to 8 turns. A judge model scores each
conversation against a rubric, with the scripted checks kept:
- understood what they meant (even when said badly)
- found the right cause, in how many turns, without asking the same thing twice
- smooth: answers what was asked, acknowledges, no robotic repetition, right length for voice
- safe: urgency right, no invented prices or specs
- got them to the outcome they wanted (an answer, a garage, a booking, nothing)
About 30 personas, each run 3 times (replies vary). Output: a score per area and transcripts.
The judge is checked against Noah's own ratings on 10 transcripts before it's trusted.

## Phase 2: receiving and answering smoothly

- Understanding: a short "what they mean" step before he answers, for messages that are vague,
  long or mixed-language (car, symptom, when, what they want), so the reply answers the real
  question. Luganda and Ugandan-English car words to the hearing hints and his prompt
  (e.g. "emotoka", "kigaali", "boda", "the car is refusing to start", "it is moving rough").
- Diagnosis like a mechanic: he keeps a small case file through the conversation (symptoms
  heard, causes still possible, causes ruled out, questions asked) built from the graph's
  symptom -> cause links, and asks the question that best splits the causes left. Finding when
  one cause is clearly ahead. Measured as turns-to-right-cause and repeated questions.
- Natural voice: short acknowledgements while he looks things up ("Okay, a squeal when
  braking..."), better end-of-turn detection, picking up cleanly after an interruption
  (he knows what he'd already said), and never reading out tool syntax.

## Phase 3: remembering and following up

- Memory as facts, not only summaries: the car's mileage, its last service, open problems,
  bookings and their outcomes, the driver's preferences (cheap vs. quick, their area).
- He opens with what matters ("How did the brakes go at Kato Auto?") when there's an open
  problem or a recent booking, and never recites memory otherwise.

## Phase 4: agentic features, safest first

- A. Follow-through: after a booking, a check-in the next day (in the app, then SMS or push),
  the outcome recorded (fixed, not fixed, price paid), a reminder when it's due again (oil,
  brake fluid, timing belt by mileage and date). Needs: a scheduler (a jobs table polled by
  the backend), notifications, and the driver's consent to be messaged.
- D. Maintenance plan: from the car, mileage and the service history he remembers: what's due
  now, soon and later, with typical Kampala costs once a mechanic has supplied them.
- B. Errands: "find brake pads for my Premio under 150k": a multi-step task he runs in the
  background (search sources, compare, check it fits his car, using shared engines), then
  comes back with a short list. Needs sources we're allowed to use (Jiji listings already;
  parts shops to be found), a task loop with a step limit, and a progress card.
- C. Garage go-between: he asks partner garages for a quote and a slot (WhatsApp Business or
  SMS), then confirms with the driver before booking. Needs real partner garages who agree,
  a messaging account, and the driver's yes before every message sent in their name.

## Order and what each needs from Noah

1. Phase 1 (eval): nothing; about $2-5 of model calls a run.
2. Phase 2: real voice clips of Ugandan drivers for the hearing eval (evals/hearing/), and a
   list of Luganda and local car words he should know.
3. Phase 3: nothing new.
4. Phase 4A/D: decide SMS (Africa's Talking) or push; typical service costs from a mechanic.
5. Phase 4B: which parts shops or sites to search.
6. Phase 4C: partner garages and a WhatsApp Business account.
