// ============================================================
// FILE: src/app/api/vendor/products/route.ts
// REPLACES: the entire existing file
// FEATURES: 1 (SKU duplicate check), 2 (bulk_create with mode), 3 (bulk_delete)
// ============================================================

import { revalidateProductPage } from '@/lib/stock'
import { withThumbs } from '@/lib/image'
import { NextRequest, NextResponse } from 'next/server'
import { damageLine, repairedLine } from '@/lib/damage'
import { roleAllows, forbidden, pgSafe, isUUID, MAX_UPLOAD_BYTES } from '@/lib/security'
import { revalidatePath } from 'next/cache'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { generateProductSlug } from '@/lib/slug'
import { isLooseCount } from '@/lib/looseCount'
import { getRemainingLayers, refreshProductCost } from '@/lib/fifoCost'
import { locationCanonicalizer } from '@/lib/locations'

// cost_vat_rate from a form or CSV: a 0–100 number, else left unset. Sets
// cost_includes_vat false with it — the cost typed is the net figure.
function vatRateField(v: any): Record<string, any> {
  if (v === null || v === undefined || v === '') return {}
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n <= 100 ? { cost_vat_rate: n, cost_includes_vat: false } : {}
}

async function getVendor() {
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  const { data: vendor } = await admin.from('vendors').select('*').eq('user_id', user.id).eq('status', 'approved').single()
  if (vendor) return { ...vendor, callerUserId: user.id, callerRole: 'owner' }
  // Check if staff member
  const { data: staffLink } = await admin.from('vendor_staff').select('*, vendor:vendors(*)').eq('user_id', user.id).eq('active', true).single()
  if (staffLink?.vendor) return { ...staffLink.vendor, callerUserId: user.id, callerRole: staffLink.role || 'cashier' }
  return null
}

// A count correction may shrink stock only a little. Beyond either limit the
// goods have not been "miscounted" — they are gone, and that is a Write-off,
// which names a reason and charges the loss to profit. Owner-set 2026-08-25.
const SMALL_DROP_UNITS = 2
const SMALL_DROP_VALUE = 5000
// Deliberately excludes damaged / lost / theft: those must go through
// Write-offs, not vanish inside a stocktake.
const DROP_REASONS = ['miscounted', 'found_elsewhere', 'used_in_shop', 'data_entry_error']

// A count that goes DOWN leaves the FIFO layers claiming more units than the
// shelf holds (IT/1177: on-hand 1, layers 3). Take the missing units off the
// newest layers first — the oldest stock is what was sold, the newest is what
// was never there.
async function trimCostLayers(admin: any, productId: string, units: number) {
  let left = Math.max(0, Math.round(units))
  if (left <= 0) return
  const { data: layers } = await admin.from('cost_layers')
    .select('id, quantity_remaining').eq('product_id', productId).gt('quantity_remaining', 0)
    .order('received_at', { ascending: false }).order('created_at', { ascending: false })
  for (const l of layers || []) {
    if (left <= 0) break
    const take = Math.min(left, Number(l.quantity_remaining) || 0)
    if (take <= 0) continue
    await admin.from('cost_layers').update({ quantity_remaining: Number(l.quantity_remaining) - take }).eq('id', l.id)
    left -= take
  }
}

function generateSKU() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let id = 'P-'
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)]
  return id
}


// ── Why a product won't delete ───────────────────────────────────────────────
// A product that appears on a sale, a GRN or a transfer is referenced by those
// records, and Postgres refuses to delete it — correctly, since removing it
// would leave that history pointing at nothing. Postgres words this as:
//   Key (id)=(…) is still referenced from table "sale_items".
// which means nothing to a shop, so translate it and point at Hide, which is
// what the operator actually wants.
const DELETE_BLOCKERS: Record<string, string> = {
  sale_items:        'it appears on a sale',
  credit_note_items: 'it appears on a credit note',
  grn_items:         'it appears on a goods-received note',
  stock_transfers:   'it was transferred between shops',
  cost_layers:       'it still has stock cost layers',
  stock_writeoffs:   'it appears on a write-off',
  supplier_returns:  'it appears on a supplier return',
}

function blockedTable(err: any): string | null {
  return (String(err?.details || err?.message || '').match(/table "([a-z_]+)"/) || [])[1] || null
}

/**
 * Remove one product row, and only its own photos. Nothing is destroyed unless
 * the product itself can go — photos are cleared only when they turn out to be
 * the one thing holding the delete up.
 */
async function deleteProductRow(admin: ReturnType<typeof createAdminClient>, productId: string) {
  let { error } = await admin.from('products').delete().eq('id', productId)
  if (error && blockedTable(error) === 'product_images') {
    await admin.from('product_images').delete().eq('product_id', productId)
    ;({ error } = await admin.from('products').delete().eq('id', productId))
  }
  // A REVERSED transfer records a movement that was undone — nothing went
  // anywhere, so there is no history for it to protect. Clear those rows and
  // try again. A live transfer still blocks, and rightly so.
  if (error && blockedTable(error) === 'stock_transfers') {
    const { data: live } = await admin.from('stock_transfers')
      .select('id').neq('status', 'reversed')
      .or(`from_product_id.eq.${isUUID(productId) ? productId : '00000000-0000-0000-0000-000000000000'},to_product_id.eq.${isUUID(productId) ? productId : '00000000-0000-0000-0000-000000000000'}`)
      .limit(1)
    if (!live || live.length === 0) {
      await admin.from('stock_transfers').delete().eq('status', 'reversed')
        .or(`from_product_id.eq.${isUUID(productId) ? productId : '00000000-0000-0000-0000-000000000000'},to_product_id.eq.${isUUID(productId) ? productId : '00000000-0000-0000-0000-000000000000'}`)
      ;({ error } = await admin.from('products').delete().eq('id', productId))
    }
  }
  if (!error) await admin.from('product_images').delete().eq('product_id', productId)
  return error
}

function explainBlockedDelete(name: string, err: any): string {
  const table = blockedTable(err)
  const why = (table && DELETE_BLOCKERS[table]) || 'other records still refer to it'
  return `"${name}" can't be deleted because ${why} — removing it would break that record. Use Hide instead: it disappears from the shop and the POS, and the history stays intact.`
}


// A piece off assembly 143610 is 143610A; the next is 143610B. The label reads
// its own lineage. The catalogue already uses letter suffixes for other things
// — 105410 has an A and a B on the shelf today — so this takes the first
// letter NOT already in use for this vendor, never the first letter. A–Z, then
// AA–ZZ; a random SKU only if all 702 are somehow taken.
async function nextPieceSku(admin: any, vendorId: string, parentSku: string | null): Promise<string> {
  const base = String(parentSku || '').trim()
  if (!base) return generateSKU()
  const { data } = await admin.from('products').select('sku').eq('vendor_id', vendorId).like('sku', base + '%')
  const taken = new Set<string>((data || []).map((r: any) => String(r.sku)))
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (const a of L) { const c = base + a; if (!taken.has(c)) return c }
  for (const a of L) for (const b of L) { const c = base + a + b; if (!taken.has(c)) return c }
  return generateSKU()
}

export async function POST(req: NextRequest) {
  const vendor = await getVendor()
  if (!vendor) return NextResponse.json({ error: 'Not authorized' }, { status: 403 })

  const body = await req.json()
  const { action } = body
  const admin = createAdminClient()

  // ─── COST LAYERS — the full breakdown behind a "Rs.X–Y" range ───
  // Read-only, oldest first: exactly the order a real sale would draw from,
  // so what's shown here matches what the next sale will actually cost.
  if (action === 'cost_layers') {
    const { productId } = body
    if (!productId) return NextResponse.json({ success: false, error: 'productId required' }, { status: 400 })
    const { data: product } = await admin.from('products').select('vendor_id').eq('id', productId).single()
    if (!product || product.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
    const layers = await getRemainingLayers(admin, vendor.id, productId)
    return NextResponse.json({
      success: true,
      layers: layers.map(l => ({ unit_cost: Math.round(l.unit_cost), quantity_remaining: l.quantity_remaining, received_at: l.received_at })),
    })
  }

  // ─── DAMAGE — notes and photos (owner, 2026-10-01; src/lib/damage.ts) ───
  // damage_info: everything the stock count's damage window shows.
  // record_damage: a dated note (and condition Damaged when asked).
  // set_damage_photos: flag / unflag existing product photos as damage photos.
  // mark_repaired: condition back, a dated REPAIRED line, and the damage
  //   photos retired from the storefront (kept for staff as "before repair").
  if (['damage_info', 'record_damage', 'set_damage_photos', 'mark_repaired'].includes(action)) {
    const { productId } = body
    if (!productId) return NextResponse.json({ success: false, error: 'productId required' }, { status: 400 })
    const { data: product } = await admin.from('products').select('id, vendor_id, sku, name, condition, description, slug').eq('id', productId).single()
    if (!product || product.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
    // Customers see condition, notes and damage photos — refresh like any edit
    const refreshStorefront = () => {
      if (product.slug) revalidatePath(`/product/${product.slug}`)
      revalidatePath(`/product/${productId}`)
      revalidatePath('/')
    }
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })

    if (action === 'damage_info') {
      const { data: images, error } = await admin.from('product_images')
        .select('id, url, sort_order, is_damage, damage_marked_at, damage_resolved_at').eq('product_id', productId).order('sort_order').order('created_at')
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
      return NextResponse.json({ success: true, product: { id: product.id, sku: product.sku, name: product.name, condition: product.condition, description: product.description }, images: images || [] })
    }

    if (action === 'record_damage') {
      const note = String(body.note || '').trim()
      if (!note) return NextResponse.json({ success: false, error: 'Describe the damage first' }, { status: 400 })
      const stamp = damageLine(today, note)
      const patch: any = { description: product.description ? `${product.description}\n\n${stamp}` : stamp, updated_at: new Date().toISOString() }
      if (body.markDamaged !== false) patch.condition = 'Damaged'
      const { error } = await admin.from('products').update(patch).eq('id', productId).eq('vendor_id', vendor.id)
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
      refreshStorefront()
      return NextResponse.json({ success: true })
    }

    if (action === 'set_damage_photos') {
      const ids = Array.isArray(body.imageIds) ? body.imageIds.filter((x: any) => typeof x === 'string') : []
      if (ids.length === 0) return NextResponse.json({ success: false, error: 'Pick the photos' }, { status: 400 })
      const on = body.on === true
      const { error } = await admin.from('product_images')
        .update(on ? { is_damage: true, damage_marked_at: new Date().toISOString(), damage_resolved_at: null } : { is_damage: false, damage_marked_at: null, damage_resolved_at: null })
        .in('id', ids).eq('product_id', productId)
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
      refreshStorefront()
      return NextResponse.json({ success: true })
    }

    if (action === 'mark_repaired') {
      const CONDITIONS = ['New', 'New-Genuine', 'New-Other', 'Reconditioned']
      // Both asked for on purpose — a repair is never a default (owner, 2026-10-01)
      if (!CONDITIONS.includes(body.condition) || String(body.note || '').trim().length < 3)
        return NextResponse.json({ success: false, error: 'Choose the condition and say what was done' }, { status: 400 })
      const condition = body.condition
      const line = repairedLine(today, String(body.note || ''))
      const { error } = await admin.from('products').update({
        condition, description: product.description ? `${product.description}\n\n${line}` : line, updated_at: new Date().toISOString(),
      }).eq('id', productId).eq('vendor_id', vendor.id)
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
      await admin.from('product_images').update({ damage_resolved_at: new Date().toISOString() })
        .eq('product_id', productId).eq('is_damage', true).is('damage_resolved_at', null)
      refreshStorefront()
      return NextResponse.json({ success: true })
    }
  }

  // ─── CREATE SINGLE PRODUCT ───
  if (action === 'create') {
    const { data: pd } = body
    const sku = pd.sku?.trim() || generateSKU()
    // One spelling per shelf location (src/lib/locations.ts)
    const locs = await locationCanonicalizer(admin, vendor.id)({ loc_store: pd.loc_store, loc_floor: pd.loc_floor, loc_sub1: pd.loc_sub1, loc_sub2: pd.loc_sub2 })

    // Generate slug — try clean first, fall back to slug+sku if already taken
    const baseSlug = generateProductSlug(pd.name, pd.make, pd.model, pd.condition || 'Reconditioned')
    let slug = baseSlug
    const { data: slugTaken } = await admin.from('products').select('id').eq('slug', slug).maybeSingle()
    if (slugTaken) {
      slug = `${baseSlug}-${sku.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
    }

    const { data: product, error } = await admin.from('products').insert({
      vendor_id: vendor.id, sku, name: pd.name, description: pd.description || '',
      category: pd.category || 'Other', make: pd.make || null, model: pd.model || null,
      model_code: pd.model_code || null, year: pd.year || null, condition: pd.condition || 'Reconditioned',
      side: pd.side || null, color: pd.color || null, oem_code: pd.oem_code || null,
      price: pd.price ? parseInt(pd.price) : null, cost: pd.cost ? parseInt(pd.cost) : null,
      // The VAT on that (net) cost, asked when the cost is typed (2026-10-01)
      ...vatRateField(pd.cost_vat_rate),
      // 0 must stay 0 (GRN pre-creates at zero stock) — only ABSENT quantity defaults to 1
      show_price: pd.show_price !== false, quantity: Number.isFinite(parseInt(pd.quantity)) ? Math.max(0, parseInt(pd.quantity)) : 1,
      added_date: pd.added_date || null, is_active: true, slug,
      ...locs,
      // Tyre-specific fields
      product_type: pd.product_type || 'part',
      tyre_width:   pd.tyre_width   ? parseInt(pd.tyre_width)   : null,
      tyre_profile: pd.tyre_profile ? parseInt(pd.tyre_profile) : null,
      tyre_rim:     pd.tyre_rim     ? parseInt(pd.tyre_rim)     : null,
      origin_country: pd.origin_country?.trim() || null,
    }).select().single()
    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 400 })
    revalidatePath('/')
    // Auto-seed FIFO cost layer if opening stock + cost both provided
    const initQty  = Number.isFinite(parseInt(pd.quantity)) ? Math.max(0, parseInt(pd.quantity)) : 1
    const initCost = parseInt(pd.cost)
    if (initQty > 0 && initCost > 0 && product) {
      await admin.from('cost_layers').insert({
        vendor_id:          vendor.id,
        product_id:         product.id,
        quantity_received:  initQty,
        quantity_remaining: initQty,
        unit_cost:          initCost,
        received_at:        new Date().toISOString().slice(0, 10),
      })
    }
    return NextResponse.json({ success: true, product, message: 'Product created (ID: ' + sku + ')' })
  }

  // ─── [NEW] CHECK FOR DUPLICATE SKUs BEFORE BULK IMPORT ───
  if (action === 'bulk_check_skus') {
    const { skus } = body
    if (!skus || !Array.isArray(skus)) return NextResponse.json({ success: false, error: 'No SKUs' }, { status: 400 })

    const { data: existing } = await admin
      .from('products')
      .select('sku, name, id')
      .eq('vendor_id', vendor.id)
      .in('sku', skus)

    return NextResponse.json({
      success: true,
      duplicates: existing || [],
      duplicateSkus: (existing || []).map((e: any) => e.sku),
    })
  }

  // ─── [MODIFIED] BULK CREATE — now supports skip/update mode ───
  if (action === 'bulk_create') {
    const { products: items, mode: importMode } = body
    if (!items || !Array.isArray(items) || items.length === 0)
      return NextResponse.json({ success: false, error: 'No products' }, { status: 400 })

    // Batch helper — Supabase .in() and .insert() fail with 100+ items
    const BATCH = 80
    function chunk(arr: any[]) { const chunks = []; for (let i = 0; i < arr.length; i += BATCH) chunks.push(arr.slice(i, i + BATCH)); return chunks }

    // Check existing SKUs in batches
    const skus = items.map((item: any) => item.sku?.trim()).filter(Boolean)
    const existingMap = new Map<string, string>()
    for (const batch of chunk(skus)) {
      const { data } = await admin.from('products').select('id, sku').eq('vendor_id', vendor.id).in('sku', batch)
      if (data) data.forEach((p: any) => existingMap.set(p.sku, p.id))
    }

    const toInsert: any[] = []
    const toUpdate: any[] = []
    const skipped: string[] = []
    const canonLocs = locationCanonicalizer(admin, vendor.id)   // cached per name

    for (const item of items) {
      const sku = item.sku?.trim() || generateSKU()
      const row = {
        vendor_id: vendor.id, sku,
        name: item.name || 'Untitled Part', description: item.description || '',
        category: item.category || 'Other', make: item.make || null,
        model: item.model || null, model_code: item.model_code || null,
        year: item.year || null, condition: item.condition || 'Reconditioned',
        side: item.side || null, color: item.color || null, oem_code: item.oem_code || null,
        price: item.price ? parseInt(item.price) : null,
        cost: item.cost ? parseInt(item.cost) : null,
        ...vatRateField(item.cost_vat_rate),
        show_price: item.show_price !== false,
        quantity: parseInt(item.quantity) || 1,
        added_date: item.added_date || null, is_active: true,
        ...(await canonLocs({ loc_store: item.loc_store, loc_floor: item.loc_floor, loc_sub1: item.loc_sub1, loc_sub2: item.loc_sub2 })),
        product_type: item.product_type || (item.tyre_width ? 'tyre' : 'part'),
        tyre_width:   item.tyre_width   ? parseInt(item.tyre_width)   : null,
        tyre_profile: item.tyre_profile ? parseInt(item.tyre_profile) : null,
        tyre_rim:     item.tyre_rim     ? parseInt(item.tyre_rim)     : null,
        origin_country: item.origin_country?.trim() || null,
      }
      if (existingMap.has(sku)) {
        if (importMode === 'update') toUpdate.push({ ...row, id: existingMap.get(sku) })
        else skipped.push(sku)
      } else {
        toInsert.push(row)
      }
    }

    const results: any[] = []

    // Generate slugs for the new rows — bulk imports used to skip this, which
    // published hundreds of UUID-only URLs (flagged in Search Console as soft
    // 404s / crawl waste). Uniqueness: one query for DB collisions against all
    // base slugs, then dedupe within the batch; any collision falls back to
    // slug-sku, matching the single-create path.
    if (toInsert.length > 0) {
      const baseSlugs = toInsert.map((r: any) => generateProductSlug(r.name, r.make, r.model, r.condition))
      const taken = new Set<string>()
      for (const b of chunk([...new Set(baseSlugs)])) {
        const { data: rows } = await admin.from('products').select('slug').in('slug', b)
        for (const r of (rows || [])) if (r.slug) taken.add(r.slug)
      }
      toInsert.forEach((row: any, i: number) => {
        let slug = baseSlugs[i]
        if (taken.has(slug)) slug = `${slug}-${row.sku.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
        taken.add(slug) // also guards duplicates within this same batch
        row.slug = slug
      })
    }

    // Insert new products in batches
    for (const batch of chunk(toInsert)) {
      const { data: created, error } = await admin.from('products').insert(batch).select()
      if (error) return NextResponse.json({ success: false, error: error.message + ' (at batch insert)', status: 400 })
      results.push(...(created || []))
    }

    // Update existing products
    for (const item of toUpdate) {
      const { id, ...updateData } = item
      await admin.from('products').update({ ...updateData, updated_at: new Date().toISOString() }).eq('id', id)
      results.push({ id, ...updateData })
    }

    // Revalidate home page once for the bulk import (not per-product)
    if (toInsert.length > 0) revalidatePath('/')

    // Auto-seed FIFO cost layers for newly inserted products with qty > 0 AND cost > 0
    const today = new Date().toISOString().slice(0, 10)
    const costLayerRows: any[] = []
    for (const p of results) {
      const qty  = parseInt(p.quantity) || 0
      const cost = parseInt(p.cost)     || 0
      if (qty > 0 && cost > 0 && p.id && p.vendor_id === vendor.id) {
        costLayerRows.push({
          vendor_id:          vendor.id,
          product_id:         p.id,
          quantity_received:  qty,
          quantity_remaining: qty,
          unit_cost:          cost,
          received_at:        today,
        })
      }
    }
    if (costLayerRows.length > 0) {
      const CLBATCH = 80
      for (let i = 0; i < costLayerRows.length; i += CLBATCH) {
        await admin.from('cost_layers').insert(costLayerRows.slice(i, i + CLBATCH))
      }
    }

    return NextResponse.json({
      success: true, count: results.length, products: results, skipped,
      skippedCount: skipped.length, updatedCount: toUpdate.length,
      insertedCount: toInsert.length,
      message: `${toInsert.length} new, ${toUpdate.length} updated, ${skipped.length} skipped`,
    })
  }

  // ─── UPDATE PRODUCT ───
  if (action === 'update') {
    const { productId, data: updateData } = body
    const { data: existing } = await admin.from('products').select('vendor_id, slug, sku, cost, quantity').eq('id', productId).single()
    if (!existing || existing.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
    // Quick Assign and the Edit form save locations here — one spelling each
    const tidyData = updateData && typeof updateData === 'object' ? await locationCanonicalizer(admin, vendor.id)(updateData) : updateData
    const { error } = await admin.from('products').update(tidyData).eq('id', productId)
    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 400 })

    // A quantity that arrives here is a count changed by hand with no reason
    // asked (Sakura's count screen; older forms). It must still leave a trace:
    // the owner changed a tyre 3 → 1 on the WHEEL MART edit form on
    // 2026-09-15 and nothing anywhere recorded it. So every quantity change
    // through this path writes a stock_movements row naming who did it, and
    // the daily report lists it. WHEEL MART's forms no longer send quantity
    // at all — they go through adjust_stock, which also asks why.
    const qtyBefore = Number(existing.quantity || 0)
    const qtyAfter = updateData?.quantity != null && Number.isFinite(parseInt(updateData.quantity)) ? parseInt(updateData.quantity) : qtyBefore
    if (qtyAfter !== qtyBefore) {
      await admin.from('stock_movements').insert({
        vendor_id: vendor.id, product_id: productId, product_sku: existing.sku || '',
        movement_type: 'adjustment',
        quantity_change: qtyAfter - qtyBefore, quantity_before: qtyBefore, quantity_after: qtyAfter,
        notes: 'edited on the product form — no reason asked',
        created_by: (vendor as any).callerUserId || null,
      })
      if (qtyAfter < qtyBefore) { await trimCostLayers(admin, productId, qtyBefore - qtyAfter); await refreshProductCost(admin, vendor.id, productId) }
    }

    // "Add the cost later" workflow: products often get listed without a cost
    // and receive one manually afterwards. Without this, typing a cost into the
    // Edit form only fills the reference field — no FIFO layer exists, so sales
    // consume zero cost and GP/stock-value stay wrong forever. Setting a FIRST
    // cost on an in-stock product with no remaining layers seeds one for the
    // on-hand units. Existing layers are never touched (a later cost edit is a
    // reference change, not a purchase).
    let seededCost = false
    const newCost = parseInt(updateData?.cost)
    const hadCost = parseInt(existing.cost) > 0
    if (Number.isFinite(newCost) && newCost > 0 && !hadCost) {
      const qtyNow = updateData?.quantity != null ? parseInt(updateData.quantity) : parseInt(existing.quantity || 0)
      if (qtyNow > 0) {
        const { data: lay } = await admin.from('cost_layers').select('quantity_remaining').eq('product_id', productId)
        const remaining = (lay || []).reduce((s: number, l: any) => s + (parseInt(l.quantity_remaining) || 0), 0)
        if (remaining === 0) {
          const { error: layErr } = await admin.from('cost_layers').insert({
            vendor_id: vendor.id, product_id: productId,
            quantity_received: qtyNow, quantity_remaining: qtyNow,
            unit_cost: newCost,
            received_at: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }),
          })
          seededCost = !layErr
        }
      }
    }

    // Revalidate both slug URL and legacy UUID URL
    if (existing.slug) revalidatePath(`/product/${existing.slug}`)
    revalidatePath(`/product/${productId}`)
    return NextResponse.json({ success: true, message: seededCost ? `Product updated — cost layer seeded for on-hand stock` : 'Product updated' })
  }

  // ─── TOGGLE ACTIVE/HIDDEN ───
  if (action === 'toggle') {
    const { productId } = body
    const { data: existing } = await admin.from('products').select('vendor_id, is_active, slug').eq('id', productId).single()
    if (!existing || existing.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
    await admin.from('products').update({ is_active: !existing.is_active }).eq('id', productId)
    if (existing.slug) revalidatePath(`/product/${existing.slug}`)
    revalidatePath(`/product/${productId}`)
    revalidatePath('/')
    return NextResponse.json({ success: true, message: existing.is_active ? 'Product hidden' : 'Product visible' })
  }

  // ─── DELETE SINGLE PRODUCT ───
  if (action === 'delete') {
    const { productId } = body
    const { data: existing } = await admin.from('products').select('vendor_id, name').eq('id', productId).single()
    if (!existing || existing.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })

    // Read the photo list BEFORE anything is removed — once the product row is
    // gone the URLs are unrecoverable and the storage files would be orphaned.
    const { data: images } = await admin.from('product_images').select('url').eq('product_id', productId)

    // Delete the PRODUCT first, and check whether it worked. The old order
    // wiped the photos and the storage files up front, then discarded the
    // result of the product delete and answered "Product deleted" either way —
    // so a product held by a sale went on existing while its pictures did not.
    const delErr = await deleteProductRow(admin, productId)

    if (delErr) {
      // Nothing was destroyed — the product and its photos are as they were.
      return NextResponse.json({ success: false, error: explainBlockedDelete(existing.name, delErr) }, { status: 409 })
    }

    // Gone for real; now clean up the storage files it owned.
    if (images && images.length > 0) {
      const paths = images.map((img: any) => {
        try { const u = new URL(img.url); return u.pathname.split('/product-images/')[1] || null } catch { return null }
      }).filter((p): p is string => !!p)
      if (paths.length > 0) await admin.storage.from('product-images').remove(withThumbs(paths as string[]))
    }
    revalidatePath('/')
    return NextResponse.json({ success: true, message: 'Product deleted' })
  }

  // ─── [NEW] BULK DELETE MULTIPLE PRODUCTS ───
  if (action === 'bulk_delete') {
    const { productIds } = body
    if (!productIds || !Array.isArray(productIds) || productIds.length === 0)
      return NextResponse.json({ success: false, error: 'No products selected' }, { status: 400 })

    // Batch helper — Supabase .in() fails with 200+ IDs
    const BATCH = 100
    function chunk(arr: any[]) { const chunks = []; for (let i = 0; i < arr.length; i += BATCH) chunks.push(arr.slice(i, i + BATCH)); return chunks }

    // Verify all products belong to this vendor (batched)
    const owned: Array<{ id: string; name: string }> = []
    for (const batch of chunk(productIds)) {
      const { data } = await admin.from('products').select('id, name, vendor_id').in('id', batch)
      if (data) owned.push(...data.filter((p: any) => p.vendor_id === vendor.id).map((p: any) => ({ id: p.id, name: p.name })))
    }

    if (owned.length === 0)
      return NextResponse.json({ success: false, error: 'No matching products found' }, { status: 404 })

    // Collect the photo URLs up front — after the rows go, the storage files
    // can no longer be found.
    const pathsByProduct = new Map<string, string[]>()
    for (const batch of chunk(owned.map(p => p.id))) {
      const { data: images } = await admin.from('product_images').select('product_id, url').in('product_id', batch)
      for (const img of (images || []) as any[]) {
        let path: string | null = null
        try { path = new URL(img.url).pathname.split('/product-images/')[1] || null } catch {}
        if (path) pathsByProduct.set(img.product_id, [...(pathsByProduct.get(img.product_id) || []), path])
      }
    }

    // Try each batch as one statement, then fall back to one-by-one if it
    // fails. A batch delete is all-or-nothing: a single product held by a sale
    // would otherwise take the whole selection down with it, and the old code
    // ignored the error and reported every one as deleted.
    const deleted: string[] = []
    const blocked: string[] = []
    for (const batch of chunk(owned.map(p => p.id))) {
      const { error: batchErr } = await admin.from('products').delete().in('id', batch)
      if (!batchErr) {
        deleted.push(...batch)
        await admin.from('product_images').delete().in('product_id', batch)
        continue
      }
      // The batch is all-or-nothing, so one product held by a sale would take
      // the whole selection with it. Retry individually to keep the rest.
      for (const id of batch) {
        const oneErr = await deleteProductRow(admin, id)
        if (oneErr) blocked.push(explainBlockedDelete(owned.find(p => p.id === id)?.name || 'A product', oneErr))
        else deleted.push(id)
      }
    }

    // Only remove storage files for products that actually went
    const paths = deleted.flatMap(id => pathsByProduct.get(id) || [])
    for (let i = 0; i < paths.length; i += 100) {
      await admin.storage.from('product-images').remove(withThumbs(paths.slice(i, i + 100) as string[]))
    }

    revalidatePath('/')
    if (deleted.length === 0)
      return NextResponse.json({ success: false, error: blocked[0] || 'Nothing could be deleted' }, { status: 409 })

    return NextResponse.json({
      success: true,
      deletedCount: deleted.length,
      blocked: blocked.length > 0 ? blocked : undefined,
      message: blocked.length > 0
        ? `${deleted.length} deleted · ${blocked.length} kept because they appear in your records — hide those instead`
        : `${deleted.length} product${deleted.length > 1 ? 's' : ''} deleted`
    })
  }

  // ─── SEED COST LAYER — for stocktake upward adjustments ───
  // ─── ADJUST STOCK (audited) ───
  // The count screen and initial-stock entry go through here, NOT a bare
  // quantity update: every change writes a stock_movements row so the daily
  // report can show who moved what and why. Consumables (loose-counted
  // accessories) may go negative — a negative count is information.
  if (action === 'adjust_stock') {
    const { productId, newQuantity, reason, note, unitCost, confirmOnly } = body
    const { data: p } = await admin.from('products')
      .select('id, vendor_id, sku, name, quantity, product_type, show_in_money_in, cost').eq('id', productId).single()
    if (!p || p.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })

    const now = new Date().toISOString()
    if (confirmOnly) {
      await admin.from('products').update({ last_stock_confirmed_at: now }).eq('id', productId)
      return NextResponse.json({ success: true, quantity: p.quantity })
    }

    const target = Math.round(Number(newQuantity))
    if (!Number.isFinite(target)) return NextResponse.json({ success: false, error: 'newQuantity required' }, { status: 400 })
    if (target < 0 && !isLooseCount(p)) {
      return NextResponse.json({ success: false, error: 'Only loose-counted stock (consumables and Money-in quick items) can go below zero' }, { status: 400 })
    }
    const delta = target - Number(p.quantity || 0)

    // ── Guard rails on stock going DOWN (owner, 2026-08-25) ─────────────────
    // Profit only ever sees a loss through stock_writeoffs. A count reduced
    // here makes goods vanish with no cost of loss and no reason recorded — an
    // accounting hole, and the obvious way to bury a theft. So a decrease must
    // say why, and once it is big enough to matter it belongs in Write-offs
    // (reason + cost charged to profit) or needs a manager.
    if (delta < 0) {
      const units = Math.abs(delta)
      const unitCostOf = Math.round(Number(p.cost) || 0)
      const value = units * unitCostOf
      const isSmall = units <= SMALL_DROP_UNITS && value <= SMALL_DROP_VALUE
      const role = (vendor as any).callerRole

      if (!String(reason || '').trim() || reason === 'stocktake') {
        return NextResponse.json({
          success: false, error: 'DROP_NEEDS_REASON',
          detail: { name: p.name, units, value, isSmall },
        }, { status: 400 })
      }
      if (!DROP_REASONS.includes(reason)) {
        return NextResponse.json({
          success: false,
          error: 'Damaged, lost or stolen stock goes through Write-offs so the loss reaches profit. Count corrections accept: ' + DROP_REASONS.join(', '),
        }, { status: 400 })
      }
      if (!isSmall && role !== 'owner' && role !== 'manager') {
        return NextResponse.json({
          success: false, error: 'DROP_TOO_BIG',
          detail: {
            name: p.name, units, value,
            message: units + ' × ' + p.name + ' is Rs.' + value.toLocaleString()
              + ' of stock — too big for a count correction. Record it as a Write-off so the loss reaches profit, or ask a manager.',
          },
        }, { status: 403 })
      }
    }

    const { error: upErr } = await admin.from('products')
      .update({ quantity: target, last_stock_confirmed_at: now }).eq('id', productId)
    if (upErr) return NextResponse.json({ success: false, error: upErr.message }, { status: 400 })

    if (delta !== 0) {
      await admin.from('stock_movements').insert({
        vendor_id: vendor.id, product_id: productId, product_sku: p.sku || '',
        movement_type: 'adjustment',
        quantity_change: delta, quantity_before: Number(p.quantity || 0), quantity_after: target,
        notes: [reason || 'stocktake', note?.trim() || null].filter(Boolean).join(' — '),
        created_by: (vendor as any).callerUserId || null,
      })
      if (delta < 0) await trimCostLayers(admin, productId, -delta)
      // Initial stock / found stock with a cost → seed a FIFO layer so later
      // sales carry a real cost instead of zero.
      const cost = Math.round(Number(unitCost) || 0)
      if (delta > 0 && cost > 0) {
        await admin.from('cost_layers').insert({
          vendor_id: vendor.id, product_id: productId,
          quantity_received: delta, quantity_remaining: delta,
          unit_cost: cost, received_at: now.slice(0, 10),
        })
      }
      // The reference cost tracks the oldest remaining layer either way — a
      // trim can exhaust one, a found-stock entry adds one (owner, 2026-09-22).
      if (delta !== 0) await refreshProductCost(admin, vendor.id, productId)
    }
    return NextResponse.json({ success: true, quantity: target, delta })
  }


  // ─── BREAK A PIECE OFF A COMPLETE ASSEMBLY ─────────────────────────────────
  //
  // A door complete where the customer wants only the mirror. The piece becomes
  // a product of its own, linked back to the assembly, so it can sit in stock,
  // be transferred, or be sold through the ordinary POS — no special case
  // anywhere downstream.
  //
  // The assembly's own quantity does NOT change: it is still one door, now
  // incomplete. What changes is its cost, because part of it walked away.
  if (action === 'part_out') {
    const { parentId, name, description, price, costAssigned, quantity, category } = body
    if (!parentId || !String(name || '').trim()) {
      return NextResponse.json({ success: false, error: 'Say which assembly, and what the piece is' }, { status: 400 })
    }
    const qty = Math.max(1, parseInt(quantity) || 1)
    const moveCost = Math.max(0, Math.round(Number(costAssigned) || 0))

    const { data: parent } = await admin.from('products')
      .select('id, sku, name, vendor_id, cost, quantity, category, make, model, model_code, year, condition, product_type, parent_product_id')
      .eq('id', parentId).eq('vendor_id', vendor.id).single()
    if (!parent) return NextResponse.json({ success: false, error: 'Assembly not found' }, { status: 404 })
    if (Number(parent.quantity) <= 0) {
      return NextResponse.json({ success: false, error: `${parent.name} has none in stock — nothing to take a piece off.` }, { status: 400 })
    }
    // A piece off a piece is a chain nobody can read back, and the cost split
    // compounds. One level only.
    if (parent.parent_product_id) {
      return NextResponse.json({ success: false, error: 'That is already a piece removed from something else — take it off the original assembly instead.' }, { status: 400 })
    }
    const parentCost = Math.round(Number(parent.cost) || 0)
    if (moveCost > parentCost) {
      return NextResponse.json({
        success: false,
        error: `You can move at most Rs.${parentCost.toLocaleString()} of cost — that is all ${parent.sku} carries.`,
      }, { status: 400 })
    }

    const sku = await nextPieceSku(admin, vendor.id, parent.sku)
    const baseSlug = generateProductSlug(String(name).trim(), parent.make, parent.model, parent.condition || 'Reconditioned')
    let slug = baseSlug
    const { data: slugTaken } = await admin.from('products').select('id').eq('slug', slug).maybeSingle()
    if (slugTaken) slug = `${baseSlug}-${sku.toLowerCase().replace(/[^a-z0-9]/g, '-')}`

    const { data: child, error: childErr } = await admin.from('products').insert({
      vendor_id: vendor.id, sku, slug,
      name: String(name).trim(),
      // Where it came from, written down rather than left to memory.
      description: (String(description || '').trim() + `\n\nRemoved from ${parent.sku} — ${parent.name}`).trim(),
      category: category || parent.category || 'Other',
      make: parent.make, model: parent.model, model_code: parent.model_code,
      year: parent.year, condition: parent.condition || 'Reconditioned',
      product_type: parent.product_type || 'part',
      price: price ? parseInt(price) : null,
      cost: moveCost > 0 ? moveCost : null,
      quantity: qty, is_active: true, show_price: true,
      parent_product_id: parent.id,
    }).select().single()
    if (childErr) return NextResponse.json({ success: false, error: childErr.message }, { status: 400 })

    // Move the cost. The assembly is worth less now, by exactly what left it.
    if (moveCost > 0) {
      await admin.from('products').update({ cost: parentCost - moveCost }).eq('id', parent.id).eq('vendor_id', vendor.id)
      // Same split in the FIFO layers, or COGS would still charge the assembly
      // for a piece it no longer has. Take it off the newest layer that can
      // carry it, so the oldest cost stays where FIFO expects it.
      const { data: layers } = await admin.from('cost_layers')
        .select('id, unit_cost, quantity_remaining').eq('product_id', parent.id).eq('vendor_id', vendor.id)
        .gt('quantity_remaining', 0).order('received_at', { ascending: false })
      const layer = (layers || []).find((l: any) => Number(l.unit_cost) >= moveCost)
      if (layer) {
        await admin.from('cost_layers').update({ unit_cost: Number(layer.unit_cost) - moveCost }).eq('id', layer.id)
      }
      await admin.from('cost_layers').insert({
        vendor_id: vendor.id, product_id: child.id,
        quantity_received: qty, quantity_remaining: qty,
        unit_cost: moveCost, received_at: new Date().toISOString().slice(0, 10),
      })
    }

    const { error: logErr } = await admin.from('product_part_outs').insert({
      vendor_id: vendor.id, parent_product_id: parent.id, child_product_id: child.id,
      description: String(name).trim(), quantity: qty, cost_assigned: moveCost,
      parent_cost_before: parentCost, parent_cost_after: parentCost - moveCost,
      removed_by: (vendor as any).callerUserId || null,
    })
    if (logErr) {
      // The record of what came off the assembly IS the feature — an unlogged
      // removal leaves the next customer looking at a door that says complete.
      return NextResponse.json({
        success: false,
        error: `The piece was created but could not be logged against ${parent.sku} (${logErr.message}). Tell the owner.`,
      }, { status: 500 })
    }

    revalidatePath('/')
    // Its storefront page lists the pieces taken off it (2026-12-05)
    await revalidateProductPage(admin, parent.id)
    return NextResponse.json({
      success: true, product: child,
      message: `${child.name} (${sku}) taken off ${parent.sku}`
        + (moveCost > 0 ? ` · Rs.${moveCost.toLocaleString()} of cost moved with it` : ' · no cost moved'),
    })
  }

  // ─── WHAT HAS BEEN TAKEN OFF AN ASSEMBLY ───────────────────────────────────
  // Answers "what is no longer on this" for the product screen, and says where
  // each piece went — still here, sold, or moved to the other branch.
  if (action === 'part_outs') {
    const { productId } = body
    if (!productId) return NextResponse.json({ success: false, error: 'productId required' }, { status: 400 })
    const { data: rows } = await admin.from('product_part_outs')
      .select('id, description, quantity, cost_assigned, created_at, child_product_id, child:products!product_part_outs_child_product_id_fkey(id, sku, name, quantity, price, is_active, images:product_images(url, sort_order))')
      .eq('parent_product_id', productId).eq('vendor_id', vendor.id)
      .order('created_at', { ascending: false })

    const childIds = (rows || []).map((r: any) => r.child_product_id).filter(Boolean)
    const soldBy: Record<string, any> = {}
    if (childIds.length > 0) {
      const { data: sold } = await admin.from('sale_items')
        .select('product_id, quantity, sale:sales!inner(invoice_no, receipt_no, tax_serial, created_at, vendor_id, payment_status)')
        .eq('sale.vendor_id', vendor.id).in('product_id', childIds)
      for (const si of sold || []) {
        if ((si as any).sale?.payment_status === 'voided') continue
        const s: any = (si as any).sale
        soldBy[(si as any).product_id] = { doc: s.tax_serial || s.invoice_no || s.receipt_no, when: s.created_at }
      }
    }
    return NextResponse.json({
      success: true,
      partOuts: (rows || []).map((r: any) => ({
        id: r.id, description: r.description, quantity: r.quantity,
        costAssigned: Number(r.cost_assigned) || 0, removedAt: r.created_at,
        child: r.child ? {
          id: r.child.id, sku: r.child.sku, name: r.child.name,
          quantity: r.child.quantity, price: r.child.price, active: r.child.is_active,
          // The assembly's own photo shows the piece still attached, which is
          // exactly the wrong picture. Show the piece's own.
          image: ((r.child.images || []).slice().sort((x: any, y: any) => (x.sort_order || 0) - (y.sort_order || 0))[0] || {}).url || null,
        } : null,
        sold: r.child_product_id ? soldBy[r.child_product_id] || null : null,
      })),
    })
  }

  if (action === 'seed_cost_layer') {
    const { productId, unitCost, quantity, receivedAt } = body
    if (!productId || !unitCost || !quantity) return NextResponse.json({ success: false, error: 'productId, unitCost, quantity required' }, { status: 400 })
    const { data: p } = await admin.from('products').select('vendor_id, cost').eq('id', productId).single()
    if (!p || p.vendor_id !== vendor.id) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
    const { error } = await admin.from('cost_layers').insert({
      vendor_id:          vendor.id,
      product_id:         productId,
      quantity_received:  quantity,
      quantity_remaining: quantity,
      unit_cost:          unitCost,
      received_at:        receivedAt || new Date().toISOString().slice(0, 10),
    })
    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    // The cost the operator just typed is also the product's reference cost.
    // Seeding only the FIFO layer left products.cost null, so the item still
    // read as "missing cost", showed no margin, and — since the stock-drop
    // guard values a reduction at units × cost — was valued at zero by it.
    // Only fill a cost that isn't set: an existing one is the owner's.
    if (!(parseInt(p.cost as any) > 0)) {
      await admin.from('products').update({ cost: Math.round(Number(unitCost)) }).eq('id', productId)
    }
    return NextResponse.json({ success: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
