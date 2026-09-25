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
