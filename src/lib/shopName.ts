// ── The name a shop goes by on kuruma.lk — owner, 2026-12-03 ─────────────────
// WHEEL MART's shop record is named "MACFORCE AUTO ENGINEERING (PVT) LTD", and
// that record name also prints on POS receipts, WhatsApp bills, salary slips,
// the profit report and the bill-draft prefix (MAC-OP-…). Customers know the
// shop as "Wheel Mart" and search for it by that name ("wheel mart
// thalawathugoda"), so the STOREFRONT shows the trading name and nothing else
// changes. Every storefront loader passes shop data through here.

const PUBLIC_NAME: Record<string, { name: string; legal?: string }> = {
  'wheel-mart': { name: 'Wheel Mart', legal: 'MacForce Auto Engineering (Pvt) Ltd' },
}

type ShopLike = { name?: string | null; slug?: string | null } | null | undefined

/** The registered company behind a trading name, when they differ */
export function shopLegalName(v: ShopLike): string | undefined {
  return v?.slug ? PUBLIC_NAME[v.slug]?.legal : undefined
}

/** The shop with its storefront name */
export function publicShop<T extends ShopLike>(v: T): T {
  const known = v?.slug ? PUBLIC_NAME[v.slug] : undefined
  return known && v ? { ...v, name: known.name } : v
}

/** Products with their shop's storefront name */
export function withPublicShops<T extends { vendor?: any }>(rows: T[]): T[] {
  return rows.map(r => (r?.vendor ? { ...r, vendor: publicShop(r.vendor) } : r))
}
