// ── What the make, car and car + part pages show — 2026-12-23 ───────────────
// /suzuki, /suzuki/wagon-r and /suzuki/wagon-r/headlight share one layout
// (src/components/store/HubPage.tsx). Each used to send every part it lists to
// every visitor: 2.8 MB for Suzuki. A page now carries the first HUB_FIRST
// parts; the rest come from /api/store/car/… only when somebody asks for more
// or picks a filter.
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { storefrontImages } from '@/lib/damage'
import { fetchAllRows } from '@/lib/fetchAll'
import { slugIlike } from '@/lib/hubSlug'
import { conditionLabel, partSide, priceLabel } from '@/lib/partLabels'
import { groupByPart } from '@/lib/partPages'
import { describeProduct } from '@/lib/productDescription'
import { showsThumb } from '@/lib/showsThumb'
import { withPublicShops } from '@/lib/shopName'
import { mix } from '@/lib/storeSearch'
import type { HubFacets, HubRow } from '@/lib/hubTypes'

export const HUB_FIRST = 60

const COLUMNS = 'id, name, sku, category, make, model, model_code, side, condition, price, show_price, quantity, slug, created_at, ' +
  'product_type, tyre_brand, tyre_width, tyre_profile, tyre_rim, origin_country, vendor:vendors(name, slug), images:product_images(url, sort_order, is_damage, damage_resolved_at)'

/** Every part in stock for a make, or one of its cars, newest first. One read
 *  per render, shared by the page and its metadata. */
export const loadHub = cache(async (make: string, model = ''): Promise<any[]> => {
  const admin = createAdminClient()
  return withPublicShops(await fetchAllRows<any>((from, to) => {
    let q = (admin.from('products') as any).select(COLUMNS)
      .ilike('make', slugIlike(make))
    if (model) q = q.ilike('model', slugIlike(model))
    return q.eq('is_active', true).gt('quantity', 0)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to)
  }))
})

/** Every tyre in stock with a full size, newest first: the tyre pages */
export const loadTyres = cache(async (): Promise<any[]> => {
  const admin = createAdminClient()
  return withPublicShops(await fetchAllRows<any>((from, to) => (admin.from('products') as any).select(COLUMNS)
    .eq('is_active', true).gt('quantity', 0)
    .not('tyre_width', 'is', null).not('tyre_profile', 'is', null).not('tyre_rim', 'is', null)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to)))
})

/** The codes a part answers to. '' when the record and the name disagree. */
const codesOf = (p: any) => describeProduct(p).code.toUpperCase().split(/[/,\s]+/).filter(c => /^(?=.*[A-Z])(?=.*\d)[A-Z0-9-]{3,8}$/.test(c))

/** Only what a card and the filters need */
function slim(p: any): HubRow {
  const cover = storefrontImages(p.images).cover, codes = codesOf(p), side = partSide(p.name, p.side), price = priceLabel(p)
  return {
    id: p.id, name: p.name, slug: p.slug, make: p.make, model: p.model, cond: conditionLabel(p.condition), at: p.created_at,
    images: cover ? [{ url: cover.url }] : [],
    ...(codes.length ? { codes } : {}), ...(side ? { side } : {}), ...(price ? { price: p.price, show_price: true } : {}),
    // A tyre with no photo gets a drawn badge from these
    ...(!cover && showsThumb(p) ? { category: p.category, product_type: p.product_type, tyre_width: p.tyre_width, tyre_profile: p.tyre_profile, tyre_rim: p.tyre_rim, origin_country: p.origin_country } : {}),
  }
}

/** A make or a car mixes its kinds of part, so it doesn't open on ten of the
 *  same battery; one kind of part is simply newest first. */
export function hubRows(parts: any[], oneKind = false): HubRow[] {
  const rows = (oneKind ? parts : mix(parts)).map(slim), n = new Map<string, number>()
  for (const r of rows) for (const c of r.codes || []) n.set(c, (n.get(c) || 0) + 1)
  // "MH55" on 3 records is the MH55S of a thousand others, last letter missing
  const full = (c: string) => [...n].find(([k, m]) => k.length === c.length + 1 && k.startsWith(c) && m > 10 * n.get(c)!)?.[0] || c
  for (const r of rows) if (r.codes) r.codes = [...new Set(r.codes.map(full))]
  return rows
}

export function hubFacets(rows: HubRow[]): HubFacets {
  const count = (vals: (string | undefined)[]) => {
    const m = new Map<string, number>()
    for (const v of vals) if (v) m.set(v, (m.get(v) || 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  return {
    code: count(rows.flatMap(r => r.codes || [])).filter(([, n]) => n > 1).slice(0, 12),
    side: count(rows.map(r => r.side)), cond: count(rows.map(r => r.cond)),
  }
}

/** The full list behind a page, in the page's own order */
export async function hubList([make, model, part]: string[]): Promise<HubRow[]> {
  const parts = await loadHub(make, model)
  return part ? hubRows(groupByPart(parts).find(g => g.seo.slug === part)?.items || [], true) : hubRows(parts)
}
