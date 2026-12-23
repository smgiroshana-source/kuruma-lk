// ── What a part page offers next — 2026-12-23 ───────────────────────────────
// "Related Parts" was any 8 rows from the same shop or category, so a Fit
// bonnet offered Vezel tail lamps. Now:
//   twin  — the same part for the other side, when it is in stock
//   same  — more of this part type for this car (tyres: the same size)
//   car   — other parts for this car, one of each kind
// Read while the cached page is rebuilt, so a visit costs nothing.
import type { SupabaseClient } from '@supabase/supabase-js'
import { partPageOf, hubSlug } from '@/lib/partPages'
import { slugIlike } from '@/lib/hubSlug'
import { otherSideName } from '@/lib/partLabels'
import { withPublicShops } from '@/lib/shopName'

// The tyre fields draw the brand and size badge when there is no photo
const CARD = 'id, slug, sku, name, make, model, category, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, price, show_price, condition, vendor_id, vendor:vendors(name, slug), images:product_images(url, sort_order, is_damage, damage_resolved_at)'
const MAX = 10

export type RelatedParts = { twin: any | null; same: any[]; car: any[] }

export async function relatedParts(admin: SupabaseClient, p: any): Promise<RelatedParts> {
  const live = (select: string) => (admin.from('products') as any).select(select).eq('is_active', true).gt('quantity', 0).neq('id', p.id)
  const cards = async (ids: string[]) => {
    if (!ids.length) return []
    const { data } = await live(CARD).in('id', ids)
    const by = new Map(((data as any[]) || []).map(r => [r.id, r]))
    return withPublicShops(ids.map(i => by.get(i)).filter(Boolean))
  }

  // Tyres: the same size, then the same rim
  if (p.tyre_width && p.tyre_rim) {
    const size = (q: any) => p.tyre_profile ? q.eq('tyre_profile', p.tyre_profile) : q.is('tyre_profile', null)
    const { data } = await size(live(CARD).eq('tyre_width', p.tyre_width).eq('tyre_rim', p.tyre_rim)).order('created_at', { ascending: false }).limit(MAX)
    return { twin: null, same: withPublicShops((data as any[]) || []), car: [] }
  }

  const other = otherSideName(String(p.name || '').trim())
  const twinQuery = other
    ? live(CARD).ilike('name', other.replace(/[\\%_]/g, c => '\\' + c)).limit(5)
    : Promise.resolve({ data: [] })
  // Names only: the part type is read from the name, then the few chosen
  // parts are loaded with their photos
  const poolQuery = p.model
    ? live('id, name, category, condition').ilike('model', slugIlike(hubSlug(p.model))).order('created_at', { ascending: false }).limit(500)
    : live('id, name, category, condition').eq('category', p.category).ilike('make', slugIlike(hubSlug(p.make || ''))).order('created_at', { ascending: false }).limit(100)
  const [{ data: twins }, { data: pool }] = await Promise.all([twinQuery, poolQuery])

  // The same shop first, and a sound one before a damaged one
  const rank = (t: any) => (t.vendor_id === p.vendor_id ? 0 : 1) + (/damaged/i.test(t.condition || '') ? 2 : 0)
  const twin = withPublicShops([...((twins as any[]) || [])].sort((a, b) => rank(a) - rank(b)).slice(0, 1))[0] || null

  const kind = partPageOf(p.name, p.category)?.slug
  const same: string[] = [], car: string[] = [], seen = new Set<string>()
  for (const r of (pool as any[]) || []) {
    if (r.id === twin?.id) continue
    const k = partPageOf(r.name, r.category)?.slug
    if (kind && k === kind) { if (same.length < MAX) same.push(r.id) }
    else if (k && !seen.has(k) && car.length < MAX) { seen.add(k); car.push(r.id) }
  }
  const rows = await cards([...same, ...car])
  return { twin, same: rows.filter(r => same.includes(r.id)), car: rows.filter(r => car.includes(r.id)) }
}
