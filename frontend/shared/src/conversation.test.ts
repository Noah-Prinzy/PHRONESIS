import { describe, expect, it } from 'vitest'
import { soundsUnfinished, takeSentences, withObservations } from './conversation'

describe('takeSentences', () => {
  it('takes finished sentences and keeps the unfinished rest', () => {
    expect(takeSentences('That’s your front pads. Want me to find some')).toEqual({
      sentences: ['That’s your front pads.'],
      rest: 'Want me to find some',
    })
  })

  it('keeps numbers whole', () => {
    expect(takeSentences('About 180,000 shillings, and 12.6 V is fine. Next')).toEqual({
      sentences: ['About 180,000 shillings, and 12.6 V is fine.'],
      rest: 'Next',
    })
  })

  it('waits for the space after the last full stop', () => {
    expect(takeSentences('Pull over now.').sentences).toEqual([])
  })

  it('handles questions, exclamations and ellipses', () => {
    expect(takeSentences('Stop! Is it hot? Well... maybe ').sentences).toEqual(['Stop!', 'Is it hot?', 'Well...'])
  })
})

describe('soundsUnfinished', () => {
  it('hears a pause mid-thought', () => {
    expect(soundsUnfinished('It makes a noise when')).toBe(true)
    expect(soundsUnfinished('and then the, um')).toBe(true)
    expect(soundsUnfinished('It started last week and')).toBe(true)
    expect(soundsUnfinished('The noise is like…')).toBe(true)
  })

  it('hears a finished thought', () => {
    expect(soundsUnfinished('It makes a noise when I turn left at speed')).toBe(false)
    expect(soundsUnfinished('My brakes squeal')).toBe(false)
    expect(soundsUnfinished('')).toBe(false)
  })
})

describe('withObservations', () => {
  it('adds what he noticed after your words, as notes', () => {
    expect(withObservations('What is this?', [{ kind: 'photo', seen: 'Oil on the valve cover.' }])).toBe(
      'What is this?\n\n[What you noticed in the photo they showed you: Oil on the valve cover.]'
    )
  })

  it('works with no words at all', () => {
    expect(withObservations('', [{ kind: 'sound', seen: 'A rhythmic knock.' }])).toBe(
      '[What you noticed in the sound they showed you: A rhythmic knock.]'
    )
  })
})
