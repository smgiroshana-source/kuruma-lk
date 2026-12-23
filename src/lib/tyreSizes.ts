// ── Tyre size pages: facts per size — 2026-12-04 ──────────────────────────────
// Search Console: "165 70 r14 tyre price in sri lanka" sat at position 34 while
// /tyres/165-70-r14 existed. The page wrote the size only as "165/70R14" (one
// token to a search engine, "70R14", never matching "70 r14") and every size
// page carried the same paragraphs with the numbers swapped. Everything here is
// arithmetic on the size or a fact from the listings — never a fitment claim.

export type TyreRow = {
  name: string
  make?: string | null
  tyre_brand?: string | null
  condition?: string | null
  origin_country?: string | null
  tyre_width: number
  tyre_profile: number
  tyre_rim: number
  vendor?: { name?: string | null } | null
}

export type TyreSize = { width: number; profile: number; rim: number }

export const tyreSizeOf = (r: any): TyreSize => ({ width: r.tyre_width, profile: r.tyre_profile, rim: r.tyre_rim })

/** /tyres/165-70-r14 — the same slug the sitemap, product and shop pages build */
export const tyreSizeSlug = (s: TyreSize) => `${s.width}-${s.profile}-r${s.rim}`

// Width 2–3 digits: motorbike sizes (90/90R12) were linked from the hub and
// listed in the sitemap but answered 404 under the old 3-digit pattern.
export function parseTyreSizeSlug(slug: string): TyreSize | null {
  const m = slug.match(/^(\d{2,3})-(\d{2})-r(\d{2})$/)
  return m ? { width: +m[1], profile: +m[2], rim: +m[3] } : null
}

/** "165/70R14" — how the sidewall prints it */
export const tyreLabel = (s: TyreSize) => `${s.width}/${s.profile}R${s.rim}`
/** "165/70 R14" — how people type it; the R14 stands alone as a search word */
export const tyreSearchLabel = (s: TyreSize) => `${s.width}/${s.profile} R${s.rim}`
/** The other ways buyers write the same size */
export const tyreAliases = (s: TyreSize) => [
  tyreLabel(s), `${s.width} ${s.profile} R${s.rim}`, `${s.width}/${s.profile}/${s.rim}`, `${s.width}-${s.profile}-${s.rim}`,
]

/** Sidewall, overall diameter and revolutions per km, in whole units */
export function tyreGeometry(s: TyreSize) {
  const sidewall = (s.width * s.profile) / 100
  const diameter = s.rim * 25.4 + 2 * sidewall
  const circumference = Math.PI * diameter
  return {
    sidewall: Math.round(sidewall),
    diameter: Math.round(diameter),
    circumference: Math.round(circumference),
    revsPerKm: Math.round(1_000_000 / circumference),
    exactDiameter: diameter,
  }
}

/** Brand as recorded; null when the listing has none (never guessed from the name) */
export function tyreBrandOf(r: Pick<TyreRow, 'make' | 'tyre_brand'>) {
  const b = (r.make || r.tyre_brand || '').trim()
  if (!b) return null
  // "GOOD RIDE" → "Good Ride"; a word of 1–2 letters stays capitals ("GT Radial")
  return b.split(/\s+/).map(w => w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
}

/** Same slug rule as the make hubs (src/app/[make]/page.tsx) */
export const brandSlug = (b: string) => b.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')

/** [value, count] pairs, most first */
export function tally(values: (string | null | undefined)[]) {
  const m = new Map<string, number>()
  for (const v of values) { const k = String(v || '').trim(); if (k) m.set(k, (m.get(k) || 0) + 1) }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** In-stock sizes whose overall diameter is within `pct` % of this one,
 *  nearest first — the usual tolerance a fitter starts from. */
export function sameDiameterSizes(size: TyreSize, others: TyreSize[], pct = 3) {
  const d = tyreGeometry(size).exactDiameter
  return others
    .filter(o => tyreSizeSlug(o) !== tyreSizeSlug(size))
    .map(o => ({ size: o, diffPct: ((tyreGeometry(o).exactDiameter - d) / d) * 100 }))
    .filter(o => Math.abs(o.diffPct) <= pct)
    .sort((a, b) => Math.abs(a.diffPct) - Math.abs(b.diffPct))
}
