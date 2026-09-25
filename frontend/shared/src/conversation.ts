export interface Turn {
  role: 'user' | 'assistant'
  content: string
}

/**
 * Cut finished sentences off the front of streamed text, so each one can be
 * voiced while the rest of the reply is still arriving. A sentence ends at
 * . ! or ? followed by whitespace; "12.6 V" and "180,000" stay whole because
 * nothing follows their punctuation but a digit.
 */
export function takeSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = []
  const boundary = /[.!?…]+["')\]]*\s+/g
  let start = 0
  let match: RegExpExecArray | null
  while ((match = boundary.exec(buffer))) {
    const end = match.index + match[0].length
    const sentence = buffer.slice(start, end).trim()
    if (sentence) sentences.push(sentence)
    start = end
  }
  return { sentences, rest: buffer.slice(start) }
}

/** Words that, when a sentence stops on them, mean the speaker isn't finished. */
const TRAILING = new Set(
  "and but because so or um uh erm like the a an to with when if that then which my of for is was it".split(" ")
)

/**
 * Whether what someone has said so far sounds like they paused mid-thought
 * ("it makes a noise when…", "and then the, um"), so it's worth waiting longer
 * before answering.
 */
export function soundsUnfinished(text: string): boolean {
  const t = text.trim().toLowerCase()
  if (!t) return false
  if (/(,|\.\.\.|…|-)$/.test(t)) return true
  const last = t.replace(/[^a-z' ]/g, " ").trim().split(/\s+/).pop() ?? ""
  return TRAILING.has(last)
}
