import { describe, expect, it } from 'vitest'
import { firstName, formatPhone, toInternational } from './phone'

describe('toInternational', () => {
  it('accepts the ways people write Ugandan numbers', () => {
    for (const typed of ['0772 123 456', '772123456', '+256 772 123456', '256-772-123-456'])
      expect(toInternational(typed)).toBe('+256772123456')
  })

  it('keeps other countries as typed', () => {
    expect(toInternational('+254 712 345 678')).toBe('+254712345678')
  })

  it('rejects what cannot be a mobile number', () => {
    for (const typed of ['', '0414 123 456', '77212345', '07721234567', 'hello']) expect(toInternational(typed)).toBeNull()
  })
})

describe('formatPhone', () => {
  it('groups a Ugandan number for reading', () => {
    expect(formatPhone('+256772123456').replaceAll(String.fromCharCode(0xa0), ' ')).toBe('+256 772 123 456')
  })
})

describe('firstName', () => {
  it('takes the first word', () => {
    expect(firstName('  Noah Prinzy ')).toBe('Noah')
  })
})
