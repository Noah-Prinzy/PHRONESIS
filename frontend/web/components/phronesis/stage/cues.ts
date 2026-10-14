import type { Show } from "./holo"

/*
 * What appears while he talks. Each sentence he starts saying is read for the parts of
 * him it names; each part brings its object onto the stage, in that scene's place, linked
 * to the part before it in the pipeline. Mentioning a part from another scene clears the
 * stage for that one. Read from his own words as he speaks them, so it costs no time and
 * never depends on the model choosing to show anything.
 */

interface Cue {
  show: Show
  words: RegExp
  /** Linked from this part (by label) when it's on stage. */
  from?: string
}

type Scene = "how" | "built" | "car"

const SCENES: Record<Scene, Cue[]> = {
  // How he works: hearing → thinking → knowledge, and thinking → speaking.
  how: [
    {
      show: { kind: "microphone", label: "Hearing", sub: "your voice · Voxtral", position: [-3, -0.1, 0] },
      words: /\b(hear|hears|heard|hearing|listen\w*|microphone|mic|recording|flash-lite|voxtral|speech recognition)\b/i,
    },
    {
      show: { kind: "brain", label: "Thinking", sub: "Mistral Small 4", position: [-1, 0.25, -0.4] },
      // Not "think": "I think it's the pads" mustn't bring up his brain.
      words: /\b(mistral|gemma(?! ?embed)|brain|think with|language model|my tools)\b/i,
      from: "Hearing",
    },
    {
      show: { kind: "library", label: "Knowledge", sub: "EmbeddingGemma · pgvector", position: [1, -0.05, -0.2] },
      words: /\b(search\w*|librar\w*|passages?|articles?|rag|retriev\w*|embedding\w*|knowledge|meaning)\b/i,
      from: "Thinking",
    },
    {
      show: { kind: "speaker", label: "Speaking", sub: "Voxtral · Mistral", position: [3, 0, 0], scale: 0.9 },
      words: /\b(speak\w*|my voice|text-to-speech|aloud|captions?)\b/i,
      from: "Thinking",
    },
  ],
  // What he's built with: the five parts, screens down to data.
  built: [
    {
      show: { kind: "laptop", label: "Screens", sub: "Next.js · React · three.js", position: [-3.4, -0.1, 0], scale: 0.8 },
      words: /\b(next\.?js|react|screens?|web app|three\.?js|tailwind|shadcn|front ?end)\b/i,
    },
    {
      show: { kind: "server", label: "Backend", sub: "Hono · TypeScript", position: [-1.7, 0, -0.3], scale: 0.75 },
      words: /\b(back ?end|hono|node|better auth|sign-?in)\b/i,
      from: "Screens",
    },
    {
      show: { kind: "gears", label: "AI engine", sub: "Python · FastAPI", position: [0, 0.05, -0.4], scale: 0.8 },
      words: /\b(python|fastapi|ai engine|my engine)\b/i,
      from: "Backend",
    },
    {
      show: { kind: "database", label: "Memory", sub: "PostgreSQL · pgvector", position: [1.7, 0, -0.3], scale: 0.8 },
      words: /\b(postgres\w*|pgvector|database|neon)\b/i,
      from: "AI engine",
    },
    {
      show: { kind: "chart", label: "Data", sub: "R", position: [3.4, 0, 0], scale: 0.8 },
      words: /(\bR\b(?! ?[&']))|\b(jiji|scrap\w*|data work|price models?)\b/,
      from: "Memory",
    },
  ],
  car: [],
}

// The cars that have a hologram shape, and how they're named aloud.
const CARS: { words: RegExp; label: string; sub: string; url: string }[] = [
  { words: /\bprado\b/i, label: "Land Cruiser Prado", sub: "J150", url: "/cars/toyota-land-cruiser-prado-j150.glb" },
  { words: /\bhiace\b/i, label: "Toyota Hiace", sub: "H200", url: "/cars/toyota-hiace-h200.glb" },
  { words: /\bland cruiser\b/i, label: "Land Cruiser", sub: "J70", url: "/cars/toyota-land-cruiser-j70-toyota-land-cruiser.glb" },
  { words: /\b(premio|hologram)\b/i, label: "Toyota Premio", sub: "T260", url: "/cars/toyota-premio-second-generation-t260.glb" },
]

export interface Cued {
  /** The scene changed: clear the stage first. */
  fresh: boolean
  shows: { show: Show; from?: string }[]
}

/** Tracks which scene is up, and turns each sentence he says into what to show. */
export class Cues {
  private scene: Scene | null = null
  private car: string | null = null

  reset() {
    this.scene = null
    this.car = null
  }

  read(sentence: string): Cued {
    // Earliest mention first, so the pipeline builds in the order he says it.
    const found = (Object.keys(SCENES) as Scene[])
      .flatMap((scene) => SCENES[scene].map((cue) => ({ scene, cue, at: sentence.search(cue.words) })))
      .filter((f) => f.at >= 0)
      .sort((a, b) => a.at - b.at)
      .slice(0, 3)
    if (!found.length) {
      // A car only when the sentence names no part of him ("three.js draws the hologram" is about the screens).
      const car = CARS.find((c) => c.words.test(sentence))
      if (!car) return { fresh: false, shows: [] }
      // One car at a time: a different car replaces it.
      const fresh = this.scene !== "car" || this.car !== car.label
      this.scene = "car"
      this.car = car.label
      const sub = `${car.sub} · made from photos by TRELLIS.2`
      return { fresh, shows: [{ show: { kind: "car", label: car.label, sub, url: car.url, position: [0, -0.3, 0], scale: 1.5 } }] }
    }
    // The scene is the one this sentence names most; the other scene's parts wait their turn.
    const counts = found.reduce<Record<string, number>>((n, f) => ({ ...n, [f.scene]: (n[f.scene] ?? 0) + 1 }), {})
    const scene = (Object.keys(counts) as Scene[]).sort((a, b) => counts[b] - counts[a])[0]
    const fresh = scene !== this.scene
    this.scene = scene
    return { fresh, shows: found.filter((f) => f.scene === scene).map((f) => ({ show: f.cue.show, from: f.cue.from })) }
  }
}
