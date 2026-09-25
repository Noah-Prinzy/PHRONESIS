/**
 * Phone numbers as people type them in Uganda — "0772 123 456", "772123456",
 * "+256 772 123456" — turned into the international form sign-in needs
 * (+256772123456). A number starting with "+" from another country is kept as
 * typed. Returns null when it can't be a mobile number.
 */
export function toInternational(input: string): string | null {
  const typed = input.trim()
  const digits = typed.replace(/\D/g, '')
  if (typed.startsWith('+') && !digits.startsWith('256')) return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null
  const local = digits.replace(/^256/, '').replace(/^0/, '')
  // Ugandan mobile numbers: 7, then eight digits (MTN, Airtel, Lyca…).
  return /^7\d{8}$/.test(local) ? `+256${local}` : null
}

const NBSP = String.fromCharCode(0xa0)

/** +256772123456 → "+256 772 123 456", for reading back to the person; it never breaks across lines. */
export function formatPhone(international: string): string {
  const m = /^\+256(\d{3})(\d{3})(\d{3})$/.exec(international)
  return m ? `+256${NBSP}${m[1]}${NBSP}${m[2]}${NBSP}${m[3]}` : international
}

/** The first word of a name, for how he addresses you. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}
