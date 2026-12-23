// How a part's facts read on the storefront: one wording everywhere.

/** Conditions as stored ("New-Genuine", "Recondition") → as a buyer reads them */
export function conditionLabel(c?: string | null): string {
  const k = String(c || '').trim().toLowerCase()
  if (!k) return ''
  if (k.startsWith('recondition')) return 'Reconditioned'
  if (k === 'new-genuine') return 'New genuine'
  if (k === 'new-other' || k === 'new') return 'New'
  return k.charAt(0).toUpperCase() + k.slice(1)
}

type Side = 'left' | 'right'
const LEFT = /\b(lhs|lh|left)\b/i, RIGHT = /\b(rhs|rh|right)\b/i

function sideIn(v?: string | null): Side | null {
  const s = String(v || ''), l = LEFT.test(s), r = RIGHT.test(s)
  return l === r ? null : l ? 'left' : 'right'
}

/** The name says one side and the record the other ("… Tail lamp RHS" saved
 *  as LHS: 9 parts on 2026-12-23). Neither is stated; the buyer is told to ask. */
export function sideClash(name?: string | null, side?: string | null): boolean {
  const a = sideIn(name), b = sideIn(side)
  return !!a && !!b && a !== b
}

/** Left or right, from the name or the record. Null when unknown or in doubt. */
export function partSide(name?: string | null, side?: string | null): Side | null {
  return sideClash(name, side) ? null : sideIn(name) || (LEFT.test(String(name)) ? null : sideIn(side))
}

const SWAP: Record<string, string> = { lhs: 'RHS', rhs: 'LHS', lh: 'RH', rh: 'LH', left: 'Right', right: 'Left' }

/** The same part's name for the other side, or null when the name has no side */
export function otherSideName(name: string): string | null {
  if (LEFT.test(name) === RIGHT.test(name)) return null
  return name.replace(/\b(lhs|rhs|lh|rh|left|right)\b/gi, w => SWAP[w.toLowerCase()])
}

/** "Sakura Auto Parts" → "Sakura" where a card has little room */
export const shortShop = (name?: string | null) => String(name || '').replace(/ Auto Parts$/i, '')

export function priceLabel(p: { price?: number | string | null; show_price?: boolean | null }): string | null {
  // 0 means "not priced yet", never "free"
  return p.show_price && Number(p.price) > 0 ? `Rs.${Number(p.price).toLocaleString('en-LK')}` : null
}

/** "Headlight" → "headlights", "Hybrid Battery" → "hybrid batteries", "ECU" → "ECUs" */
export function manyOf(label: string): string {
  const l = label.split(' ').map(w => /[a-z]/.test(w) ? w.toLowerCase() : w).join(' ')
  if (/(s|wiring)$/.test(l)) return l
  if (/[^aeiou]y$/.test(l)) return l.slice(0, -1) + 'ies'
  return l + (/(ch|sh|x)$/.test(l) ? 'es' : 's')
}

const CODES = new Set(['BMW', 'PHEV', 'CRV', 'HRV', 'CHR', 'ZRV', 'BYD', 'JAC', 'DFSK', 'MG', 'KIA'])
/** A make or model as people write it: records hold "WAGON R" and "wagon r";
 *  the part's own name usually has it right, else shouting is toned down. */
export function vehicleWord(stored?: string | null, name?: string | null): string {
  const v = String(stored || '').replace(/\s+/g, ' ').trim()
  if (!v) return ''
  const at = String(name || '').toLowerCase().indexOf(v.toLowerCase())
  const own = at >= 0 ? String(name).slice(at, at + v.length) : v
  return own.split(' ').map(w => /^[A-Z]{3,}$/.test(w) && !CODES.has(w) ? w[0] + w.slice(1).toLowerCase() : w).join(' ')
}
