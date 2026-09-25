import { describe, expect, it } from 'vitest'
import { takeSentences } from './conversation'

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
