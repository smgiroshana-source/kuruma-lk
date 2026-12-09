// ── A sold-out part sends the buyer to similar parts in stock — owner, 2026-12-09 ──
// 145759 (Toyota Aqua ABS actuator) sold on 10 Nov 2026, yet a customer opened
// its page from an old link a month later and phoned the shop about it: the
// page still showed "Ask Price", WhatsApp and Call, and said "Sold out" only
// in the details table far down. A sold part's page now redirects (307) to the
// nearest page that has stock, with ?sold=<part ID> so the banner
// (src/components/SoldNotice.tsx) can say why.
//
// Order: same car + part type (/toyota/aqua/abs-actuator) → the car
// (/toyota/aqua) → the make (/toyota) → home. Tyres: the same size → /tyres.
// A model missing from the record is read from the name; a misspelt make
// ("Suzzuki") is replaced by the make that carries that model.
// Each step is used only when it has stock, because an empty hub is a real 404.
// Runs only when the cached page is rebuilt (the sale revalidates it), so it
// costs nothing per visit.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/fetchAll'
import { slugIlike } from '@/lib/hubSlug'
import { groupByPart, hubSlug, partPageOf } from '@/lib/partPages'

type SoldProduct = {
  name: string
  category?: string | null
  make?: string | null
  model?: string | null
  tyre_width?: number | string | null
  tyre_profile?: number | string | null
  tyre_rim?: number | string | null
}

async function inStockCount(q: any): Promise<number> {
  const { count, error } = await q.eq('is_active', true).gt('quantity', 0)
  if (error) throw error
  return count || 0
}

type Row = { make: string | null; model: string | null; name: string; category: string | null }

export async function similarInStockPath(admin: SupabaseClient, p: SoldProduct): Promise<string> {
  const inStock = (select: string, filter: (q: any) => any) => fetchAllRows<Row>((from, to) =>
    filter((admin.from('products') as any).select(select)).eq('is_active', true).gt('quantity', 0).order('id').range(from, to))

  // Tyres: the same size, else all tyres. A size with no profile (165R14) has
  // no page of its own.
  if (p.tyre_width) {
    if (p.tyre_profile && p.tyre_rim) {
      const n = await inStockCount((admin.from('products') as any).select('id', { count: 'exact', head: true })
        .eq('tyre_width', p.tyre_width).eq('tyre_profile', p.tyre_profile).eq('tyre_rim', p.tyre_rim))
      if (n > 0) return `/tyres/${p.tyre_width}-${p.tyre_profile}-r${p.tyre_rim}`
    }
    return '/tyres'
  }

  let make = p.make ? hubSlug(p.make) : ''
  let model = p.model ? hubSlug(p.model) : ''

  // No model saved (a Prius part recorded as make TOYOTA only): read it from
  // the name against the models this make has in stock, longest first.
  if (make && !model) {
    const models = [...new Set((await inStock('model', q => q.ilike('make', slugIlike(make))))
      .map(r => hubSlug(r.model || '')).filter(m => m.length >= 2))].sort((a, b) => b.length - a.length)
    const name = ` ${hubSlug(p.name).replace(/-/g, ' ')} `
    model = models.find(m => name.includes(` ${m.replace(/-/g, ' ')} `)) || ''
  }

  if (model) {
    // Every in-stock part of this model, any make, so a misspelt make
    // ("Suzzuki Wagon R") still finds the car: its own make if stocked, else
    // the make that most often carries the model.
    const rows = await inStock('make, model, name, category', q => q.ilike('model', slugIlike(model)))
    const byMake = new Map<string, Row[]>()
    for (const r of rows) {
      const m = hubSlug(r.make || '')
      if (m) byMake.set(m, [...(byMake.get(m) || []), r])
    }
    if (!byMake.has(make) && byMake.size) make = [...byMake].sort((a, b) => b[1].length - a[1].length)[0][0]
    const car = byMake.get(make) || []
    if (car.length) {
      // groupByPart is the car + part page's own grouping, so "has stock"
      // means the same thing here as there.
      const part = partPageOf(p.name, p.category)
      if (part && groupByPart(car).some(g => g.seo.slug === part.slug)) return `/${make}/${model}/${part.slug}`
      return `/${make}/${model}`
    }
  }

  if (!make) return '/'
  const n = await inStockCount((admin.from('products') as any).select('id', { count: 'exact', head: true }).ilike('make', slugIlike(make)))
  return n > 0 ? `/${make}` : '/'
}
