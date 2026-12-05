// ── A Part ID typed as a piece of another item — 2026-12-05 ──────────────────
// The "Remove a piece" tool (part_out, src/app/api/vendor/products/route.ts)
// numbers pieces of 147040 as 147040A, 147040B … and links each to its
// assembly. Staff typed them by hand instead — 46 of 49 at WHEEL MART, in mixed
// schemes (147040A1, 147062AAA, 145197AA2, 147040L/R) — so two different
// pieces read as duplicates (PRCP-01856) and the bumper still says "Complete".

type P = { id: string; sku?: string | null; quantity?: number | null; parent_product_id?: string | null; name?: string | null }

/** The item a typed Part ID looks like a piece of: an existing ID ending in a
 *  digit, followed by letters (and maybe digits) — 147040A1 → 147040. The
 *  original assembly, never a piece of a piece (part_out allows one level). */
export function pieceParentOf<T extends P>(typed: string, products: T[]): T | null {
  const sku = String(typed || '').trim().toUpperCase()
  if (!sku) return null
  const bySku = new Map<string, T>()
  for (const p of products) if (p.sku) bySku.set(String(p.sku).toUpperCase(), p)
  if (bySku.has(sku)) return null // an ID that already exists is a different problem
  for (let i = 1; i < sku.length; i++) {
    const base = sku.slice(0, i), rest = sku.slice(i)
    if (!/\d$/.test(base) || !/^[A-Z]+\d*$/.test(rest)) continue
    const p = bySku.get(base)
    if (p && !p.parent_product_id) return p
  }
  return null
}

/** The ID the tool would give the next piece — same rule as nextPieceSku() */
export function nextPieceSkuOf(parentSku: string, products: P[]): string {
  const base = String(parentSku || '').trim()
  const taken = new Set(products.map(p => String(p.sku || '')))
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (const a of L) if (!taken.has(base + a)) return base + a
  for (const a of L) for (const b of L) if (!taken.has(base + a + b)) return base + a + b
  return base + '?'
}
