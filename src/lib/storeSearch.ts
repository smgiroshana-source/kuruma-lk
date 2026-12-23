// ── The storefront's search — 2026-12-23 ─────────────────────────────────────
// About 1 in 5 customer searches found nothing, mostly for the way they were
// typed: "wagonr", "toyota chr", "rv 5 head light", "axio 165" (NKE165),
// "55s" (MH55S), "vits", "wagun". Both the parts and the search are brought to
// one spelling (same()), a word nobody stocks is read as the nearest one that
// exists, and when nothing fits every word the closest parts are offered and
// SAID to be only the closest. Runs in the browser on the parts already loaded:
// no server call. Test any change against real searches (search_logs).

import { partPageOf } from './partPages'
import { partType } from './demand'
import { vehicleWord } from './partLabels'

/** One spelling for the many ways the same thing is written */
export function same(s: string): string {
  return ` ${s.toLowerCase()} `
    .replace(/[‐-―]/g, '-')
    .replace(/\ba\s?\/\s?c\b/g, 'ac').replace(/\b([lr])\s?\/\s?h\b/g, '$1hs').replace(/\bh\s?\/\s?l\b/g, 'headlight').replace(/\bt\s?\/\s?l\b/g, 'taillight')
    // Tyre sizes: 185/65R15, 185 65 15, 185-65r-15, 1856515
    .replace(/\b([1-3]\d5)(\d[05])(1[2-9]|2[0-2])\b/g, '$1/$2r$3')
    .replace(/\b(\d{2,3})\s*[/ -]\s*(\d{2})\s*[/ -]?\s*z?r?\s*[/ -]?\s*(1[0-9]|2[0-4])\b(?!\d)/g, '$1/$2r$3')
    .replace(/\b(1\d5)\s*[/ -]?\s*r\s*-?\s*(1\d)\b/g, '$1r$2')
    .replace(/[^a-z0-9/]+/g, ' ')
    .replace(/\/(?!\d\dr\d)/g, ' ')
    .replace(/\bc hr\b/g, 'chr').replace(/\bn box\b/g, 'nbox').replace(/\bx trail\b/g, 'xtrail').replace(/\b(zr|hr|cr) v\b/g, '$1v')
    .replace(/\b[wv]ag+[aeou]?n? ?r\b/g, 'wagonr')
    .replace(/\bhead ?(lamp|light|lite)s?\b/g, 'headlight').replace(/\b(tail|back|rear) ?(lamp|light|lite)s?\b/g, 'taillight')
    .replace(/\bfog ?(lamp|light)s?\b/g, 'foglight').replace(/\bday ?(time)?(running)? ?(lamp|light)s?\b/g, 'daylight')
    .replace(/\b(buffer|bufer|baffer|bumber|bamper)s?\b/g, 'bumper').replace(/\b(bonet|bonnet|hood)s?\b/g, 'bonnet').replace(/\bgrille?s?\b/g, 'grill')
    .replace(/\b(dic?k(y|ey|i|ie)|tail gate|back door|boot lid|trunk( lid)?)\b/g, 'tailgate')
    .replace(/\b(wind (screen|shield)|windshield|front glass)\b/g, 'windscreen').replace(/\bmud guard\b/g, 'mudguard')
    .replace(/\btires?\b/g, 'tyre').replace(/\b(lh|left)( side)?\b/g, 'lhs').replace(/\b(rh|right)( side)?\b/g, 'rhs').replace(/\b([lr]hs) side\b/g, '$1')
    // "g p 5", "k s p 130", "w 30": a code typed with gaps
    .replace(/\b(?:[a-z] ){1,3}\d+[a-z]?\b/g, m => m.replace(/ /g, '')).replace(/^(\d{3}) (\d0|\d5)$/, '$1/$2')
    .replace(/\bvits\b/g, 'vitz').replace(/\bdays\b/g, 'dayz').replace(/\bsu[sz]+u?[ck]+[iy]\b/g, 'suzuki')
    .replace(/\s+/g, ' ').trim()
}

export type StorePart = {
  id: string; name: string; sku?: string | null; category?: string | null; make?: string | null; model?: string | null
  condition?: string | null; created_at?: string; vendor_id?: string; product_type?: string | null
  tyre_width?: number | null; tyre_profile?: number | null; tyre_rim?: number | null
  images?: { url: string }[] | null
}
export type Doc<T extends StorePart = StorePart> = {
  p: T
  name: string[]    // words of its own name
  more: string[]    // words it also answers to: ID, make, model, code digits, part type, tyre size
  type: string      // partType(): what it is
  label: string     // "Headlight"; '' when unsorted
  size: string      // "185/65R15" for a tyre
}
export type Car = { make: string; model: string; words: string[]; n: number }
export type StoreIndex<T extends StorePart = StorePart> = {
  docs: Doc<T>[]; words: string[]; freq: Map<string, number>; cars: Car[]; sizes: [string, number][]; synonyms: string[][][]
}

const ALSO: Record<string, string> = { wagonr: 'wagon', tailgate: 'dicky', bumper: 'buffer', windscreen: 'windshield', taillight: 'tail', headlight: 'head' }

const labels = new Map<string, { label: string; words: string[] }>()
function labelOf(p: StorePart, type: string) {
  const key = `${type}|${type.startsWith('Other') ? '' : 1}`
  let v = labels.get(key)
  if (!v) {
    const s = partPageOf(p.name, p.category)
    v = { label: type === 'Tyre / tube' ? 'Tyres and tubes' : s?.label || '', words: s ? same(`${s.label} ${s.also || ''}`).split(' ') : [] }
    labels.set(key, v)
  }
  return v
}

/** Everything the search needs, worked out once per load of the parts list */
export function buildIndex<T extends StorePart>(parts: T[], synonymGroups: string[][] = []): StoreIndex<T> {
  const freq = new Map<string, number>(), cars = new Map<string, Car>(), sizes = new Map<string, number>()
  const docs = parts.map((p): Doc<T> => {
    const name = [...new Set(same(p.name).split(' '))]
    const type = partType(p.name, p.category), { label, words } = labelOf(p, type)
    const more = new Set([...same(`${p.sku || ''} ${p.make || ''} ${p.model || ''}`).split(' '), ...words])
    // MH55S also answers to 55s, NKE165 to 165, ZVW30 to w30: that is how people say them
    for (const w of name) { const m = w.match(/^[a-z]{0,3}([a-z])(\d{1,3}[a-z]?)$/); if (m) more.add(m[2]).add(m[1] + m[2]) }
    // The word as people start typing it, before it is brought to one spelling
    for (const w of [...name, ...more]) if (ALSO[w]) more.add(ALSO[w])
    const wheel = /wheel|\brim/i.test(p.name)
    if (wheel) more.add('rim').add('wheel')
    let size = ''
    if (p.tyre_width && p.tyre_rim) {
      size = p.tyre_profile ? `${p.tyre_width}/${p.tyre_profile}R${p.tyre_rim}` : `${p.tyre_width}R${p.tyre_rim}`
      more.add(size.toLowerCase()).add(`r${p.tyre_rim}`).add(String(p.tyre_rim)).add('inch')
      if (p.tyre_profile) more.add(String(p.tyre_profile))
      if (!wheel) { more.add('tyre'); sizes.set(size, (sizes.get(size) || 0) + 1) }
    }
    for (const w of name) more.delete(w)
    more.delete('')
    for (const w of new Set([...name, ...more])) freq.set(w, (freq.get(w) || 0) + 1)
    if (p.make && p.model) {
      const key = same(`${p.make} ${p.model}`)
      const c = cars.get(key)
      if (c) c.n++
      else cars.set(key, { make: vehicleWord(p.make, p.name), model: vehicleWord(p.model, p.name), words: same(p.model).split(' '), n: 1 })
    }
    return { p, name, more: [...more], type, label, size }
  })
  // The shop's own list of other names. "front bumper" in a group that has
  // "bumper" is left out: it would lose the "front".
  const synonyms = synonymGroups.map(g => {
    const all = [...new Set(g.map(same))].filter(Boolean).map(x => x.split(' '))
    return all.filter(a => !all.some(b => b !== a && b.length < a.length && b.every(w => a.includes(w))))
  }).filter(g => g.length > 1)
  return {
    docs, freq, synonyms, words: [...freq.keys()].sort(),
    cars: [...cars.values()].sort((a, b) => b.n - a.n), sizes: [...sizes].sort((a, b) => b[1] - a[1]),
  }
}

/** Does this word of a part answer to this word of the search? */
const hit = (w: string, t: string) => w === t || (w.startsWith(t) && (!/^\d{1,3}$/.test(t) || !/\d/.test(w[t.length])))
/** Is any part's word reached by it? (binary search on the sorted words) */
function known(ix: StoreIndex, t: string): boolean {
  let lo = 0, hi = ix.words.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (ix.words[m] < t) lo = m + 1; else hi = m }
  for (; lo < ix.words.length && ix.words[lo].startsWith(t); lo++) if (hit(ix.words[lo], t)) return true
  return false
}

/** Letters to change, add, drop or swap to get from one word to the other */
function gap(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
/** How a word sounds: "mirra" and "mirror" are the same */
function sound(s: string): string {
  const G = 'aeiouyhw|bfpv|cgjkqsxz|dt|l|mn|r'.split('|')
  let out = s[0], last = ''
  for (const c of s.slice(1)) { const g = String(G.findIndex(x => x.includes(c))); if (g !== last && g !== '0') out += g; last = g }
  return out
}
/** Words in stock that this misspelt one probably means, best first */
function nearWords(ix: StoreIndex, w: string): string[] {
  if (w.length < 4 || /\d/.test(w)) return []
  const s = sound(w), out: [number, string][] = []
  for (const x of ix.words) {
    if (x.length < 3 || /\d/.test(x) || Math.abs(x.length - w.length) > 2) continue
    const g = gap(w, x), alike = sound(x) === s
    if (g === 0 || g > (w.length >= 6 || (w.length === 5 && alike) ? 2 : 1)) continue
    if (g === 2 && x[0] !== w[0]) continue
    out.push([g - (alike ? 0.6 : 0) - Math.min(0.5, Math.log10(ix.freq.get(x)!) / 6), x])
  }
  return out.sort((a, b) => a[0] - b[0]).slice(0, 4).map(x => x[1])
}

type Term = { alts: string[][]; word: string }
const FILLER = /^(hs|parts?|spares?|prices?|for|in|of|the|and|with|sri|lanka|srilanka|a|an|sale|buy|need|want|used)$/

/** The search's words as they will be looked for, and whether any was corrected */
function readWords(ix: StoreIndex, q: string): { words: string[]; fixed: boolean } {
  let t = same(q).split(' ').filter(Boolean), fixed = false
  const real = t.filter(w => !FILLER.test(w))
  if (real.length) t = real
  // "rv 5", "mh 55 s": together they are a code in stock
  for (let i = 0; i < t.length - 1; i++) {
    const j = t[i] + t[i + 1]
    if (/^[a-z]{1,4}\d/.test(j) && /^\d/.test(t[i + 1]) ? known(ix, j) : ix.freq.has(j) && (!known(ix, t[i]) || !known(ix, t[i + 1]) || /^[a-z]+\d+[a-z]$/.test(j))) { t.splice(i, 2, j); i-- }
  }
  const words = t.flatMap(w => {
    if (known(ix, w)) return [w]
    const one = w.replace(/(ie)?s$/, m => (m === 'ies' ? 'y' : ''))
    if (one.length > 2 && known(ix, one)) return [one]
    // "vezeldoor", "frontbumper", "landcruiser": two words run together
    for (let i = w.length - 2; i > 1; i--) if (ix.freq.has(w.slice(0, i)) && (ix.freq.has(w.slice(i)) || (w.length - i > 2 && known(ix, w.slice(i))))) return [w.slice(0, i), w.slice(i)]
    const near = nearWords(ix, w)[0]
    if (near) { fixed = true; return [near] }
    return [w]
  })
  return { words, fixed }
}

/** Words → terms, each with the other names the shop uses for it */
function toTerms(ix: StoreIndex, words: string[]): Term[] {
  const out: Term[] = []
  for (let i = 0; i < words.length;) {
    let took = 1, alts: string[][] = [[words[i]]]
    for (const g of ix.synonyms) for (const ph of g) {
      if (ph.length >= took && ph.every((w, k) => words[i + k] === w)) { if (ph.length > took) alts = []; took = ph.length; alts = [ph, ...alts.filter(a => a !== ph), ...g.filter(x => x !== ph)] }
    }
    out.push({ alts, word: words.slice(i, i + took).join(' ') })
    i += took
  }
  return out
}

/** 0 = no; higher = closer (own name before make/model/type, whole word before part of one) */
function termScore(d: Doc, t: Term): number {
  let best = 0
  t.alts.forEach((alt, k) => {
    let s = 0
    for (const w of alt) {
      const v = d.name.includes(w) ? 4 : d.name.some(x => hit(x, w)) ? 3 : d.more.includes(w) ? 2.5 : d.more.some(x => hit(x, w)) ? 2 : 0
      if (!v) return
      s += v
    }
    best = Math.max(best, s / alt.length - (k ? 1 : 0))
  })
  return best
}

const newest = (a: StorePart, b: StorePart) => (a.created_at! < b.created_at! ? 1 : a.created_at! > b.created_at! ? -1 : 0)

function match<T extends StorePart>(ix: StoreIndex<T>, terms: Term[], type: string): Doc<T>[] {
  const out: [number, Doc<T>][] = []
  for (const d of ix.docs) {
    let s = 0
    for (const t of terms) { const v = termScore(d, t); if (!v) { s = -1; break } s += v }
    if (s < 0) continue
    if (type && d.type === type) s += 3
    if (d.p.condition === 'Damaged') s -= 0.5
    if (d.p.images?.length) s += 0.4
    out.push([s, d])
  }
  return out.sort((a, b) => b[0] - a[0] || newest(a[1].p, b[1].p)).map(x => x[1])
}

export type SearchResult<T extends StorePart = StorePart> = {
  docs: Doc<T>[]
  exact: boolean        // false: nothing fits every word, these are only the closest
  fixed: string | null  // the spelling searched for instead
  words: string[]
  hasType: boolean      // the search names a kind of part
}

const SAY: Record<string, string> = { taillight: 'tail light', foglight: 'fog light', chr: 'C-HR', wagonr: 'wagon r', nbox: 'N-Box', xtrail: 'X-Trail', lhs: 'LHS', rhs: 'RHS' }
export const say = (words: string[]) => words.map(w => SAY[w] || (/\d/.test(w) ? w.toUpperCase() : w)).join(' ')

export function searchParts<T extends StorePart>(ix: StoreIndex<T>, q: string): SearchResult<T> {
  let { words, fixed } = readWords(ix, q)
  const typeOf = (w: string[]) => { const t = partType(w.join(' ')); return t.startsWith('Other') ? '' : t }
  const done = (docs: Doc<T>[], exact: boolean, w = words): SearchResult<T> => ({ docs, exact, fixed: fixed ? say(w) : null, words: w, hasType: !!typeOf(w) })
  if (!words.length) return done([], true)
  // Digits alone: the start of a part ID, or a model code or tyre size
  let docs = words.length === 1 && /^\d{2,3}$/.test(words[0])
    ? ix.docs.filter(d => d.p.sku?.startsWith(words[0])).concat(match(ix, toTerms(ix, words), '')).filter((d, i, a) => a.indexOf(d) === i)
    : match(ix, toTerms(ix, words), typeOf(words))
  if (docs.length) return done(docs, true)

  // Every word is in stock somewhere but not together: one may be a slip that
  // happens to be another word ("fender lamb")
  for (let i = 0; i < words.length; i++) for (const n of nearWords(ix, words[i])) {
    const w = words.map((x, k) => (k === i ? n : x))
    docs = match(ix, toTerms(ix, w), typeOf(w))
    if (docs.length) { fixed = true; return done(docs, true, w) }
  }

  // Nothing fits it all. A part ID is either there or it isn't; for the rest,
  // leave out what matters least: the side, then a word nobody stocks, then
  // the model code, then the part — the car goes last.
  if (words.length < 2 || words.some(w => /^\d{5,7}[a-z]?$/.test(w))) return done([], false)
  const terms = toTerms(ix, words)
  const carWords = new Set(ix.cars.flatMap(c => [...c.words, ...same(c.make).split(' ')]))
  // "rv5 condenser" names no car, so the code is the car
  const named = terms.some(t => carWords.has(t.word))
  const rank = (t: Term) => /^[lr]hs$/.test(t.word) ? 0 : !known(ix, t.word.split(' ')[0]) ? 1 : /\d/.test(t.word) ? (named ? 2 : 4) : carWords.has(t.word) ? 4 : 3
  const left = terms.map((t, i) => ({ t, i, r: rank(t) })).sort((a, b) => a.r - b.r)
  for (const x of left) {
    const keep = terms.filter(t => t !== x.t)
    docs = match(ix, keep, typeOf(words))
    if (docs.length) return done(docs, false)
  }
  for (let n = 2; n < left.length; n++) {
    const keep = left.slice(n).map(x => x.t)
    docs = match(ix, keep, typeOf(words))
    if (docs.length) return done(docs, false)
  }
  return done([], false)
}

export type Suggestions<T extends StorePart = StorePart> = {
  fixed: string | null
  car: { q: string; make: string; n: number } | null       // "Vezel RV5"
  kinds: { q: string; label: string; n: number }[]          // that car + a kind of part
  sizes: { size: string; n: number }[]
  parts: T[]
  total: number
}

/** The car a search is about: named in it, or known from its model code */
function carOf(ix: StoreIndex, r: SearchResult): Car | null {
  const by = ix.cars.find(c => c.n > 2 && c.words.every(w => r.words.some(x => x === w || (x.length > 2 && hit(w, x)))))
  if (by || !r.exact || r.docs.length < 3 || !r.words.some(w => /^[a-z]+\d/.test(w))) return by || null
  const n = new Map<string, number>()
  for (const d of r.docs) if (d.p.model) { const k = same(d.p.model); n.set(k, (n.get(k) || 0) + 1) }
  const [top] = [...n].sort((a, b) => b[1] - a[1])
  return top && top[1] >= r.docs.length * 0.7 ? ix.cars.find(c => c.words.join(' ') === top[0]) || null : null
}

/** What to offer while someone is still typing */
export function suggest<T extends StorePart>(ix: StoreIndex<T>, q: string): Suggestions<T> {
  const r = searchParts(ix, q)
  const out: Suggestions<T> = { fixed: r.fixed, car: null, kinds: [], sizes: [], parts: r.exact ? r.docs.slice(0, 5).map(d => d.p) : [], total: r.exact ? r.docs.length : 0 }
  const digits = q.replace(/\D/g, '')
  if (digits.length >= 3 && !/[a-z]{2}/i.test(q)) out.sizes = ix.sizes.filter(s => s[0].replace(/\D/g, '').startsWith(digits)).slice(0, 4).map(([size, n]) => ({ size, n }))
  const car = carOf(ix, r)
  if (!car) return out
  // The car with its model code when one was typed in full: "Vezel RV5"
  const codes = r.words.filter(w => /\d/.test(w) && ix.freq.has(w) && !car.words.includes(w))
  const lead = [car.model, codes.length ? say(codes) : ''].filter(Boolean).join(' ')
  const all = searchParts(ix, lead)
  if (!all.exact) return out
  out.car = { q: lead, make: car.make, n: all.docs.length }
  if (r.exact) {
    const count = (docs: Doc[]) => { const m = new Map<string, number>(); for (const d of docs) if (d.label) m.set(d.label, (m.get(d.label) || 0) + 1); return m }
    const here = count(r.docs), whole = count(all.docs)
    out.kinds = [...here].sort((a, b) => b[1] - a[1]).slice(0, r.hasType ? 1 : 5).map(([label]) => ({ q: lead, label, n: whole.get(label) || 0 })).filter(k => k.n)
  }
  return out
}

/** Newest first, without ten of the same battery in a row: a shop lists a
 *  container's worth of one part at once. Works through the list in order and
 *  only holds back a repeat until something else has been shown. */
export function mix<T extends StorePart>(parts: T[], upTo = 300): T[] {
  const head = parts.slice(0, upTo).map(p => ({ p, type: partType(p.name, p.category), car: `${p.make} ${p.model}`.toLowerCase() }))
  // Same page, but the ones with a photo first
  const rest = [...head.filter(x => x.p.images?.length), ...head.filter(x => !x.p.images?.length)], out: typeof head = []
  while (rest.length) {
    const near = out.slice(-3), far = out.slice(-9)
    let i = rest.findIndex(x => !near.some(o => o.type === x.type) && !far.some(o => o.type === x.type && o.car === x.car))
    if (i < 0) i = rest.findIndex(x => !near.some(o => o.type === x.type && o.car === x.car))
    out.push(rest.splice(Math.max(i, 0), 1)[0])
  }
  return [...out.map(x => x.p), ...parts.slice(upTo)]
}
