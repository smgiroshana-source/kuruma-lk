import { NextRequest, NextResponse } from 'next/server'
import { roleAllows, forbidden, pgSafe, isUUID, MAX_UPLOAD_BYTES } from '@/lib/security'
import { missingVatPaperwork, vatPaperworkMessage } from '@/lib/vatPaperwork'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { adjustProductQuantity } from '@/lib/stock'
import { applySupplierAdvance } from '@/lib/supplierAdvance'
import { round2, printedNetIsTotal, bookVatRate, supplierBillAmount } from '@/lib/money2'
import { supplierInvoiceNoIssue, supplierInvoiceNoCheck } from '@/lib/gazetteSerial'
import { refreshProductCost } from '@/lib/fifoCost'
import { frozenPeriodMessage, colomboMonthOf } from '@/lib/taxRates'

// The month a GRN's input VAT is claimed in — a locked (finalised) one can't
// change (owner, 2026-11-13)
const grnClaimMonthOf = (g: any) => g?.vat_claim_period || colomboMonthOf(g?.received_at)

/**
 * Hand a GRN number back to its series counter — only while it is still the
 * highest issued, so the next GRN reuses it and the run stays gapless. Returns
 * false when a later number exists; the caller must then keep the row as
 * CANCELLED so the number is accounted for (GRN-V-00003 was lost this way).
 */
async function releaseGrnNumber(admin: any, vendorId: string, grnNumber: string): Promise<boolean> {
  const m = /^GRN-([VNI])-(\d+)$/.exec(grnNumber || '')
  if (!m) return false
  const n = parseInt(m[2], 10)
  const { data } = await admin.from('vendor_sequences')
    .update({ last_number: n - 1 })
    .eq('vendor_id', vendorId).eq('series', 'grn_' + m[1].toLowerCase()).eq('last_number', n)
    .select('series')
  return !!data && data.length > 0
}

async function getVendor() {
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  const { data: vendor } = await admin.from('vendors').select('*').eq('user_id', user.id).eq('status', 'approved').single()
  if (vendor) return { ...vendor, callerRole: 'owner' }
  const { data: staffLink } = await admin.from('vendor_staff').select('*, vendor:vendors(*)').eq('user_id', user.id).eq('active', true).single()
  if (staffLink?.vendor) return { ...staffLink.vendor, callerRole: staffLink.role || 'cashier' }
  return null
}

// A supplier's earlier V-series invoice numbers, newest first (2026-12-04) —
// what supplierInvoiceNoCheck() compares a new number against.
async function supplierPriorInvoiceNos(admin: any, vendorId: string, supplierId: string | null | undefined, excludeGrnId?: string | null) {
  if (!supplierId || !isUUID(supplierId)) return [] as string[]
  let q = admin.from('grns').select('id, supplier_invoice_no')
    .eq('vendor_id', vendorId).eq('supplier_id', supplierId).eq('grn_series', 'V')
    .not('supplier_invoice_no', 'is', null)
    .order('received_at', { ascending: false }).order('created_at', { ascending: false }).limit(20)
  if (excludeGrnId && isUUID(excludeGrnId)) q = q.neq('id', excludeGrnId)
  const { data, error } = await q
  if (error) throw error
  return (data || []).map((g: any) => String(g.supplier_invoice_no))
}

/** The format refusal, or null. The "paper prints it this way" tick is not
 *  accepted from staff when this supplier's own earlier invoices are in the
 *  format — GRN-V-00024 / 00025 went in with a dash under that tick. */
async function invoiceNoRefusal(admin: any, vendor: any, supplierId: string | null | undefined, supplierName: string | null | undefined, no: any, date: any, asPrinted: boolean, excludeGrnId?: string | null) {
  if (!supplierInvoiceNoIssue(no, date)) return null
  const prior = await supplierPriorInvoiceNos(admin, vendor.id, supplierId, excludeGrnId)
  const c = supplierInvoiceNoCheck(no, date, prior, supplierName)
  if (asPrinted && (c.tickAllowed || vendor.callerRole === 'owner')) return null
  const error = `Supplier invoice no. "${String(no).trim()}": ${c.issue}` +
    (asPrinted ? ' Only the owner can accept a different style for this supplier.' : '')
  return NextResponse.json({ error, code: 'INVOICE_NO_FORMAT' }, { status: 400 })
}

// ── GET — list GRNs ───────────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const vendor = await getVendor()
  if (!vendor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)

  // ?supplierInvoices=<supplierId>[&exclude=<grnId>] — that supplier's earlier
  // invoice numbers for the GRN form's format check (one small read)
  const supplierInvoices = searchParams.get('supplierInvoices')
  if (supplierInvoices) {
    try {
      const numbers = await supplierPriorInvoiceNos(createAdminClient(), vendor.id, supplierInvoices, searchParams.get('exclude'))
      return NextResponse.json({ numbers })
    } catch (e: any) { return NextResponse.json({ error: e?.message || 'Failed' }, { status: 500 }) }
  }
  const status = searchParams.get('status')   // 'draft' | 'posted' | null = all
  const limit  = parseInt(searchParams.get('limit') || '50')

  const admin = createAdminClient()
  let query = admin
    .from('grns')
    .select('*, items:grn_items(id, product_name, product_sku, quantity, unit_cost, vat_rate, vat_amount, total_cost, product_id, foreign_currency, foreign_amount)')
    .eq('vendor_id', vendor.id)
    .order('received_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)

  if (status) query = query.eq('status', status)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ grns: data || [] })
}

// ── POST — create / post / delete GRN ────────────────────────────────────────
export async function POST(req: NextRequest) {
  const vendor = await getVendor()
  if (!vendor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const { action } = body
  // Destructive actions are owner/manager only. Any active login — a cashier
  // included — could do these before the 2026-09-02 review.
  const DESTRUCTIVE = new Set(['delete_grn', 'reverse_grn'])
  if (DESTRUCTIVE.has(action) && !roleAllows((vendor as any).callerRole, ['owner', 'manager'])) return forbidden(action, ['owner', 'manager'])
  const admin = createAdminClient()

  // ── CREATE (or update draft) ──────────────────────────────────────────────
  if (action === 'create_grn') {
    const { supplierId, supplierName, supplierInvoiceNo, supplierInvoiceDate, receivedAt, notes, items, taxInvoiceConfirmed, docNet, docVat } = body

    // A GRN records who the goods came from — supplierless receipts made the
    // payables ledger and the VAT trail silently incomplete (owner-reported).
    if (!supplierId && !String(supplierName || '').trim()) {
      return NextResponse.json({ error: 'Pick the supplier (or type a name for a one-off) before saving the GRN' }, { status: 400 })
    }
    // items: [{ productId, productName, productSku, quantity, unitCost, vatRate }]

    // Snapshot supplier TIN + VAT status at the time of receiving
    // (mirrors how we snapshot customer_tin on sales — needed for IRD input VAT claim)
    // null = unknown (manual supplier with no record) — don't assert "not VAT-registered"
    let supplierTin: string | null = null
    let supplierVatRegistered: boolean | null = null
    let supplierCountry = 'LK'
    if (supplierId) {
      const { data: sup } = await admin.from('suppliers')
        .select('tin, vat_registered, country').eq('id', supplierId).eq('vendor_id', vendor.id).single()
      if (sup) { supplierTin = sup.tin || null; supplierVatRegistered = !!sup.vat_registered; supplierCountry = sup.country || 'LK' }
    }
    // Which series this receipt belongs to — decided here, from the supplier
    // record, so the VAT register (the V series) is gapless on its own.
    //   V  VAT-registered supplier        N  not registered / one-off name
    //   I  foreign supplier (import; VAT claimed through the CUSDEC)
    const grnSeries: 'V' | 'N' | 'I' = supplierCountry !== 'LK' ? 'I' : supplierVatRegistered ? 'V' : 'N'

    if (!items || items.length === 0)
      return NextResponse.json({ error: 'At least one item required' }, { status: 400 })

    // Validate items
    for (const item of items) {
      if (!item.quantity || item.quantity < 1) return NextResponse.json({ error: 'All quantities must be ≥ 1' }, { status: 400 })
      if (item.unitCost == null || item.unitCost < 0) return NextResponse.json({ error: 'Unit cost must be ≥ 0' }, { status: 400 })
    }

    // Compute totals
    let netCost   = 0
    let inputVat  = 0
    const grnItemRows: any[] = []
    for (const item of items) {
      // Round unit cost FIRST so stored unit_cost × qty always equals the line total
      const unitCost  = Math.round(item.unitCost)
      const totalLine = item.quantity * unitCost
      const vatAmt    = Math.round(totalLine * (item.vatRate || 0) / 100)
      netCost  += totalLine
      inputVat += vatAmt
      grnItemRows.push({
        product_id:       item.productId || null,
        product_name:     item.productName,
        product_sku:      item.productSku || null,
        quantity:         item.quantity,
        unit_cost:        unitCost,
        vat_rate:         item.vatRate || 0,
        vat_amount:       vatAmt,
        total_cost:       totalLine,
        foreign_currency: item.foreignCurrency || null,
        foreign_amount:   item.foreignAmount   || null,
        // pack purchases (consumables): audit fact only — quantity is pieces
        packs:            item.packs ? Math.round(Number(item.packs)) : null,
        pieces_per_pack:  item.piecesPerPack ? Math.round(Number(item.piecesPerPack)) : null,
      })
    }
    const totalCost = netCost + inputVat

    // The total incl. VAT typed as the printed net (GRN-V-00015, 2026-11-16).
    // Checked before a number is reserved, so a refusal burns no GRN number.
    if (printedNetIsTotal(docNet, docVat, bookVatRate(netCost, inputVat))) {
      return NextResponse.json({ error: `The printed net (${docNet}) is the invoice total including VAT. Enter the amount before VAT — about ${round2(Number(docNet) - Number(docVat))}. If the paper prints no net, add up its line totals.` }, { status: 400 })
    }

    // The supplier's tax invoice number as the gazette prints it (2026-11-17).
    // Staff typed "PLTV-00170" for 26OCT_PLTV_00170, and IRD matches on it.
    // Also before a number is reserved.
    if (inputVat > 0 && grnSeries === 'V') {
      const refusal = await invoiceNoRefusal(admin, vendor, supplierId, supplierName, supplierInvoiceNo, supplierInvoiceDate, body.invoiceNoAsPrinted === true, body.grnId)
      if (refusal) return refusal
    }

    // Reserve the next number in THIS series (atomic; supabase-grn-series.sql)
    const { data: seqNum, error: seqErr } = await admin.rpc('next_grn_series_serial', { p_vendor_id: vendor.id, p_series: grnSeries })
    if (seqErr || seqNum == null)
      return NextResponse.json({ error: 'Failed to reserve GRN number: ' + seqErr?.message }, { status: 500 })

    const grnNumber = `GRN-${grnSeries}-${String(seqNum).padStart(5, '0')}`
    const confirmed = taxInvoiceConfirmed === true

    // Insert GRN header
    const { data: grn, error: grnErr } = await admin.from('grns').insert({
      vendor_id:           vendor.id,
      supplier_id:           supplierId || null,
      supplier_name:         supplierName || null,
      supplier_tin:          supplierTin,
      supplier_vat_registered: supplierVatRegistered,
      grn_number:            grnNumber,
      grn_series:            grnSeries,
      tax_invoice_confirmed:    confirmed,
      tax_invoice_confirmed_at: confirmed ? new Date().toISOString() : null,
      tax_invoice_confirmed_by: confirmed ? ((vendor as any).callerUserId || null) : null,
      supplier_invoice_no:   supplierInvoiceNo || null,
      // As printed on the supplier's tax invoice, to the cent — what Schedule
      // 02 carries. Never recomputed from the lines (owner + accountant, 2026-09-09).
      doc_net: docNet !== '' && docNet != null && Number.isFinite(Number(docNet)) ? round2(docNet) : null,
      doc_vat: docVat !== '' && docVat != null && Number.isFinite(Number(docVat)) ? round2(docVat) : null,
      // VAT Schedule 02 lists the SUPPLIER's invoice date, not our receipt date
      supplier_invoice_date: supplierInvoiceDate || null,
      received_at:         receivedAt || new Date().toISOString().slice(0, 10),
      notes:               notes || null,
      status:              'draft',
      net_cost:            netCost,
      input_vat:           inputVat,
      total_cost:          totalCost,
    }).select().single()

    if (grnErr) return NextResponse.json({ error: grnErr.message }, { status: 500 })

    // Insert line items
    const { error: itemsErr } = await admin.from('grn_items').insert(
      grnItemRows.map(r => ({ ...r, grn_id: grn.id }))
    )
    if (itemsErr) {
      // The number was minted. Give it back if it is still the latest; if a
      // later GRN already took the next one, keep this header as CANCELLED so
      // the sequence stays accounted for.
      if (await releaseGrnNumber(admin, vendor.id, grnNumber)) {
        await admin.from('grns').delete().eq('id', grn.id)
      } else {
        await admin.from('grns').update({ status: 'cancelled', notes: 'Save failed after the number was issued: ' + itemsErr.message }).eq('id', grn.id)
      }
      return NextResponse.json({ error: itemsErr.message }, { status: 500 })
    }

    return NextResponse.json({ grn: { ...grn, itemCount: grnItemRows.length }, grnNumber })
  }

  // ── POST GRN (update stock + create cost layers) ──────────────────────────
  if (action === 'post_grn') {
    // Zero-cost lines post only when explicitly confirmed as free-of-charge:
    // a forgotten cost otherwise becomes a 0-cost FIFO layer and every later
    // sale of it books 100% margin.
    {
      const { data: zeroCheck } = await admin.from('grn_items')
        .select('product_name, unit_cost').eq('grn_id', body.grnId)
      const zeros = (zeroCheck || []).filter((i: any) => Number(i.unit_cost || 0) <= 0)
      if (zeros.length > 0 && body.allowZeroCost !== true) {
        return NextResponse.json({
          error: 'ZERO_COST',
          zeroCostItems: zeros.map((i: any) => i.product_name),
        }, { status: 400 })
      }
    }
    const { grnId } = body
    if (!grnId) return NextResponse.json({ error: 'grnId required' }, { status: 400 })

    const { data: grn } = await admin
      .from('grns')
      .select('*, items:grn_items(*)')
      .eq('id', grnId)
      .eq('vendor_id', vendor.id)
      .single()

    if (!grn) return NextResponse.json({ error: 'GRN not found' }, { status: 404 })
    if (grn.status === 'posted') return NextResponse.json({ error: 'GRN already posted' }, { status: 400 })

    const items = grn.items || []
    if (items.length === 0) return NextResponse.json({ error: 'GRN has no items' }, { status: 400 })

    // Posting with VAT adds input VAT to its month — not into a finalised one
    if (items.some((i: any) => Number(i.vat_amount) > 0)) {
      const frozen = await frozenPeriodMessage(admin, vendor.id, [grnClaimMonthOf(grn)], `Posting ${grn.grn_number}`)
      if (frozen) return NextResponse.json({ error: frozen }, { status: 409 })
    }

    // Claiming input VAT? Then the supplier's tax-invoice details must be on
    // record BEFORE the purchase enters the VAT ledger. Chasing them at filing
    // time, weeks later, is how a credit gets lost. Nothing is blocked when
    // there's no VAT to claim — that purchase never reaches Schedule 02.
    // Owner, 2026-09-07: goods often arrive on a delivery note with the tax
    // invoice to follow. Blocking the post here pushed operators to set VAT
    // to 0% just to get the stock in — and the VAT trail was lost for good.
    // The post now goes through; the credit simply is not claimable until
    // the paperwork is on record (the VAT Filing Centre keeps it out of the
    // return and lists it to chase, with the 14/28-day clocks).
    const paperworkGaps = parseInt(grn.input_vat || 0) > 0 ? missingVatPaperwork(grn) : []

    // 0. Atomically claim the GRN (guards against double-posting from two tabs/clicks)
    const { data: claimed } = await admin.from('grns')
      .update({ status: 'posted', posted_at: new Date().toISOString() })
      .eq('id', grnId).eq('vendor_id', vendor.id).eq('status', 'draft')
      .select('id').maybeSingle()
    if (!claimed) return NextResponse.json({ error: 'GRN already posted' }, { status: 400 })

    // 1. Update stock quantities for each product line (atomic per product)
    for (const item of items) {
      if (item.product_id) {
        await adjustProductQuantity(admin, item.product_id, vendor.id, item.quantity)
      }
    }

    // 2. Create FIFO cost layers
    const costLayerRows = items
      .filter((i: any) => i.product_id && i.unit_cost > 0)
      .map((i: any) => ({
        vendor_id:          vendor.id,
        product_id:         i.product_id,
        grn_id:             grn.id,
        grn_item_id:        i.id,
        quantity_received:  i.quantity,
        quantity_remaining: i.quantity,
        unit_cost:          i.unit_cost,
        received_at:        grn.received_at,
      }))

    if (costLayerRows.length > 0) {
      const { error: layerErr } = await admin.from('cost_layers').insert(costLayerRows)
      if (layerErr) {
        // Roll back: restore stock and reopen the GRN as draft
        for (const item of items) {
          if (item.product_id) await adjustProductQuantity(admin, item.product_id, vendor.id, -item.quantity)
        }
        await admin.from('grns').update({ status: 'draft', posted_at: null }).eq('id', grnId)
        return NextResponse.json({ error: 'Cost layer error: ' + layerErr.message }, { status: 500 })
      }
      // The reference cost tracks the OLDEST remaining layer — usually still an
      // older, cheaper purchase even after this GRN, not automatically this
      // one's price (owner, 2026-09-22: "2 at 5,000, 4 at 6,000" should read
      // 5,000, the cost of the next unit that actually sells).
      const touched = [...new Set(costLayerRows.map((r: any) => r.product_id))]
      for (const productId of touched) await refreshProductCost(admin, vendor.id, productId as string)
    }

    // The VAT on this purchase, recorded against the product's (net) cost:
    // 18% from a VAT-registered supplier, 0% otherwise. The POS grosses the
    // cost up by it for the minimum price — a receipt has no VAT to recover,
    // so its price must clear the VAT paid. Never set before (2026-10-01):
    // P-ITV629, cost Rs.5,118 + 18%, showed a Rs.5,118 minimum instead of
    // Rs.6,039 on 11 GRN-V products.
    for (const item of items) {
      if (!item.product_id) continue
      await admin.from('products')
        .update({ cost_vat_rate: Number(item.vat_rate) || 0, cost_includes_vat: false })
        .eq('id', item.product_id).eq('vendor_id', vendor.id)
    }

    // 3. The goods now exist in stock, so the debt for them must exist too.
    // Auto-create the payable from the GRN totals (invoice total = net + VAT —
    // what the supplier actually billed). Due date follows the supplier's
    // payment terms. Without a supplier record there is nobody to owe, so no
    // payable — the response says so instead of failing the post.
    let payable: any = null
    if (grn.supplier_id && parseInt(grn.total_cost || 0) > 0) {
      const { data: sup } = await admin.from('suppliers')
        .select('payment_terms').eq('id', grn.supplier_id).eq('vendor_id', vendor.id).single()
      const termDays = sup?.payment_terms ?? 30
      const baseDate = grn.supplier_invoice_date || grn.received_at
      const due = new Date(`${baseDate}T00:00:00+05:30`)
      due.setDate(due.getDate() + termDays)
      const { data: inv, error: invErr } = await admin.from('supplier_invoices').insert({
        vendor_id: vendor.id,
        supplier_id: grn.supplier_id,
        invoice_no: grn.supplier_invoice_no || grn.grn_number,
        invoice_date: baseDate,
        due_date: due.toLocaleDateString('en-CA'),
        // What their invoice says, not our whole-rupee total (src/lib/money2.ts)
        amount: supplierBillAmount(grn.total_cost, grn.doc_net, grn.doc_vat, items.reduce((s: number, i: any) => s + (Number(i.quantity) || 0), 0)),
        amount_paid: 0,
        status: 'unpaid',
        notes: `Auto from ${grn.grn_number}`,
        grn_id: grn.id,
      }).select('id, invoice_no, amount, due_date').single()
      // The stock posting stands either way — a payable failure is reported,
      // never allowed to half-undo a posted GRN.
      if (!invErr && inv) {
        payable = inv
        // Money paid ahead to this supplier settles the new bill first
        try {
          const adv = await applySupplierAdvance(admin, vendor.id, inv.id, (vendor as any).callerUserId || null)
          if (adv.applied > 0) payable = { ...inv, advance_applied: adv.applied, remaining: adv.remaining }
        } catch (e) { console.error('supplier advance apply failed', inv.id, e) }
      }
    }

    const totalQty = items.reduce((s: number, i: any) => s + i.quantity, 0)
    return NextResponse.json({
      success: true,
      message: `GRN ${grn.grn_number} posted — ${totalQty} units received, stock updated`
        + (paperworkGaps.length > 0 ? `. ⚠️ Input VAT Rs.${parseInt(grn.input_vat || 0).toLocaleString()} is NOT claimable yet — ${vatPaperworkMessage(paperworkGaps)} Add them from GRN History.` : ''),
      missingVatPaperwork: paperworkGaps,
      payable,
      payableSkipped: !grn.supplier_id ? 'no_supplier' : (parseInt(grn.total_cost || 0) <= 0 ? 'zero_total' : null),
    })
  }

  // ── UPDATE DRAFT GRN (replace items, recalc totals) ─────────────────────
  if (action === 'update_grn') {
    const { grnId, items } = body
    if (!grnId) return NextResponse.json({ error: 'grnId required' }, { status: 400 })
    if (!items || items.length === 0) return NextResponse.json({ error: 'At least one item required' }, { status: 400 })

    const { data: grn } = await admin.from('grns').select('status, grn_number').eq('id', grnId).eq('vendor_id', vendor.id).single()
    if (!grn) return NextResponse.json({ error: 'GRN not found' }, { status: 404 })
    if (grn.status === 'posted') return NextResponse.json({ error: 'Cannot edit a posted GRN' }, { status: 400 })

    // Validate + recompute totals
    let netCost = 0, inputVat = 0
    const rows: any[] = []
    for (const item of items) {
      if (!item.quantity || item.quantity < 1) return NextResponse.json({ error: 'All quantities must be ≥ 1' }, { status: 400 })
      if (item.unitCost == null || item.unitCost < 0) return NextResponse.json({ error: 'Unit cost must be ≥ 0' }, { status: 400 })
      const unitCost  = Math.round(item.unitCost)
      const totalLine = item.quantity * unitCost
      const vatAmt    = Math.round(totalLine * (item.vatRate || 0) / 100)
      netCost  += totalLine
      inputVat += vatAmt
      rows.push({
        grn_id:           grnId,
        product_id:       item.productId || null,
        product_name:     item.productName,
        product_sku:      item.productSku || null,
        quantity:         item.quantity,
        unit_cost:        unitCost,
        vat_rate:         item.vatRate || 0,
        vat_amount:       vatAmt,
        total_cost:       totalLine,
        foreign_currency: item.foreignCurrency || null,
        foreign_amount:   item.foreignAmount   || null,
        // pack purchases (consumables): audit fact only — quantity is pieces
        packs:            item.packs ? Math.round(Number(item.packs)) : null,
        pieces_per_pack:  item.piecesPerPack ? Math.round(Number(item.piecesPerPack)) : null,
      })
    }
    const totalCost = netCost + inputVat

    // Replace items: insert new rows FIRST, then delete the old ones —
    // a failed insert no longer leaves the GRN with no items at all.
    const { data: oldItems } = await admin.from('grn_items').select('id').eq('grn_id', grnId)
    const { error: itemsErr } = await admin.from('grn_items').insert(rows)
    if (itemsErr) return NextResponse.json({ error: itemsErr.message }, { status: 500 })
    const oldIds = (oldItems || []).map((i: any) => i.id)
    if (oldIds.length > 0) await admin.from('grn_items').delete().in('id', oldIds)

    await admin.from('grns').update({ net_cost: netCost, input_vat: inputVat, total_cost: totalCost, updated_at: new Date().toISOString() }).eq('id', grnId)
    return NextResponse.json({ success: true, message: `${grn.grn_number} updated` })
  }

  // ── REVERSE POSTED GRN ────────────────────────────────────────────────────
  if (action === 'reverse_grn') {
    const { grnId } = body
    if (!grnId) return NextResponse.json({ error: 'grnId required' }, { status: 400 })

    const { data: grn } = await admin.from('grns').select('*, items:grn_items(*)').eq('id', grnId).eq('vendor_id', vendor.id).single()
    if (!grn) return NextResponse.json({ error: 'GRN not found' }, { status: 404 })
    if (grn.status === 'reversed') return NextResponse.json({ error: 'GRN already reversed' }, { status: 400 })
    if (grn.status !== 'posted') return NextResponse.json({ error: 'Only posted GRNs can be reversed' }, { status: 400 })
    if (Number(grn.input_vat) > 0) {
      const frozen = await frozenPeriodMessage(admin, vendor.id, [grnClaimMonthOf(grn)], `Reversing ${grn.grn_number}`)
      if (frozen) return NextResponse.json({ error: frozen }, { status: 409 })
    }

    const items = grn.items || []

    // Check: are any cost layers from this GRN partially or fully consumed?
    const { data: layers } = await admin.from('cost_layers').select('id, quantity_received, quantity_remaining, product_id').eq('grn_id', grnId)
    const consumed = (layers || []).filter((l: any) => l.quantity_remaining < l.quantity_received)
    if (consumed.length > 0) {
      return NextResponse.json({
        error: `Cannot reverse — ${consumed.length} cost layer(s) have already been consumed by sales. Adjust stock manually instead.`
      }, { status: 400 })
    }

    // Reverse: reduce product quantities + delete cost layers + mark reversed
    for (const item of items) {
      if (item.product_id) {
        await adjustProductQuantity(admin, item.product_id, vendor.id, -item.quantity)
      }
    }
    await admin.from('cost_layers').delete().eq('grn_id', grnId)
    await admin.from('grns').update({ status: 'reversed', posted_at: null, reversed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', grnId)

    return NextResponse.json({ success: true, message: `${grn.grn_number} reversed — stock quantities reduced, cost layers removed` })
  }

  // ── DELETE DRAFT GRN ─────────────────────────────────────────────────────
  if (action === 'delete_grn') {
    const { grnId } = body
    const { data: grn } = await admin.from('grns').select('status, grn_number, notes').eq('id', grnId).eq('vendor_id', vendor.id).single()
    if (!grn) return NextResponse.json({ error: 'GRN not found' }, { status: 404 })
    if (grn.status === 'posted') return NextResponse.json({ error: 'Cannot delete a posted GRN' }, { status: 400 })
    if (grn.status === 'cancelled') return NextResponse.json({ error: 'Already cancelled' }, { status: 400 })
    // A draft's number must not vanish with it. Still the latest in its
    // series → hand it back and remove the draft outright; otherwise the row
    // stays as CANCELLED so the register shows why that number has no goods.
    if (await releaseGrnNumber(admin, vendor.id, grn.grn_number)) {
      await admin.from('grn_items').delete().eq('grn_id', grnId)
      await admin.from('grns').delete().eq('id', grnId)
      return NextResponse.json({ success: true, message: `${grn.grn_number} deleted — the number goes back to the next GRN` })
    }
    await admin.from('grns').update({
      status: 'cancelled', updated_at: new Date().toISOString(),
      notes: (grn.notes ? grn.notes + '\n' : '') + 'Cancelled ' + new Date().toISOString().slice(0, 10) + ' — draft discarded, number kept in the sequence',
    }).eq('id', grnId)
    return NextResponse.json({ success: true, message: `${grn.grn_number} cancelled — a later GRN exists, so the number stays in the sequence as CANCELLED` })
  }

  // ── FIX PAPERWORK on an already-posted GRN ────────────────────────────────
  // The three Schedule 02 fields are a record of the SUPPLIER's document, not
  // our own figures — correcting them changes no amount, no stock and no cost
  // layer, so unlike a normal edit this is allowed after posting. Without it
  // the older GRNs that predate the posting gate could never be made filable.
  if (action === 'update_grn_invoice_info') {
    const { grnId, supplierInvoiceNo, supplierInvoiceDate, supplierTin, taxInvoiceConfirmed, docNet, docVat } = body
    if (!grnId) return NextResponse.json({ error: 'grnId required' }, { status: 400 })

    const { data: grn } = await admin.from('grns')
      .select('id, grn_number, grn_series, supplier_id, supplier_name, supplier_invoice_no, net_cost, input_vat, total_cost, doc_net, doc_vat, tax_invoice_confirmed, received_at, vat_claim_period').eq('id', grnId).eq('vendor_id', vendor.id).single()
    if (!grn) return NextResponse.json({ error: 'GRN not found' }, { status: 404 })
    if (Number(grn.input_vat) > 0 && grn.grn_series === 'V') {
      const refusal = await invoiceNoRefusal(admin, vendor, grn.supplier_id, grn.supplier_name, supplierInvoiceNo, supplierInvoiceDate, body.invoiceNoAsPrinted === true, grn.id)
      if (refusal) return refusal
    }
    {
      const n = docNet !== undefined ? docNet : grn.doc_net
      const v = docVat !== undefined ? docVat : grn.doc_vat
      if (printedNetIsTotal(n, v, bookVatRate(grn.net_cost, grn.input_vat))) {
        return NextResponse.json({ error: `The printed net (${n}) is the invoice total including VAT. Enter the amount before VAT — about ${round2(Number(n) - Number(v))}. If the paper prints no net, add up its line totals.` }, { status: 400 })
      }
    }
    // The paperwork decides whether (and how much) VAT is claimable in its month
    if (Number(grn.input_vat) > 0) {
      const frozen = await frozenPeriodMessage(admin, vendor.id, [grnClaimMonthOf(grn)], `Changing ${grn.grn_number}'s VAT invoice details`)
      if (frozen) return NextResponse.json({ error: frozen }, { status: 409 })
    }

    const confirmed = taxInvoiceConfirmed === true
    const patch: any = {
      supplier_invoice_no:   (supplierInvoiceNo   || '').trim() || null,
      supplier_invoice_date: (supplierInvoiceDate || '').trim() || null,
      supplier_tin:          (supplierTin         || '').trim() || null,
      tax_invoice_confirmed: confirmed,
      updated_at:            new Date().toISOString(),
    }
    if (docNet !== undefined) patch.doc_net = docNet !== '' && docNet != null && Number.isFinite(Number(docNet)) ? round2(docNet) : null
    if (docVat !== undefined) patch.doc_vat = docVat !== '' && docVat != null && Number.isFinite(Number(docVat)) ? round2(docVat) : null
    if (confirmed && !grn.tax_invoice_confirmed) {
      patch.tax_invoice_confirmed_at = new Date().toISOString()
      patch.tax_invoice_confirmed_by = (vendor as any).callerUserId || null
    }
    const gapsLeft = parseInt(grn.input_vat || 0) > 0 ? missingVatPaperwork(patch) : []

    const { error: upErr } = await admin.from('grns').update(patch).eq('id', grnId).eq('vendor_id', vendor.id)
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })

    // A corrected invoice number follows into the payable made from this GRN
    // and into the supplier credit notes that quote it — Schedule 04 reads the
    // credit note's own copy of the original invoice number.
    const oldNo = String(grn.supplier_invoice_no || '').trim()
    const newNo = patch.supplier_invoice_no
    if (oldNo && newNo && oldNo !== newNo) {
      const { data: bills } = await admin.from('supplier_invoices').select('id')
        .eq('vendor_id', vendor.id).eq('grn_id', grnId)
      const billIds = (bills || []).map((b: any) => b.id)
      if (billIds.length > 0) {
        await admin.from('supplier_invoices').update({ invoice_no: newNo }).in('id', billIds).eq('invoice_no', oldNo)
        await admin.from('supplier_credit_notes').update({ invoice_no: newNo })
          .eq('vendor_id', vendor.id).in('supplier_invoice_id', billIds).eq('invoice_no', oldNo)
      }
    }

    // The bill follows the printed total while nothing has touched it yet —
    // once a payment or credit is on it, its amount is left alone (owner, 2026-11-21).
    {
      const n = patch.doc_net !== undefined ? patch.doc_net : grn.doc_net
      const v = patch.doc_vat !== undefined ? patch.doc_vat : grn.doc_vat
      const { data: lines } = await admin.from('grn_items').select('quantity').eq('grn_id', grnId)
      const units = (lines || []).reduce((s: number, l: any) => s + (Number(l.quantity) || 0), 0)
      const want = supplierBillAmount(grn.total_cost, n, v, units)
      const { data: bills } = await admin.from('supplier_invoices')
        .select('id, amount, amount_paid, credit_total, cn_expected_amount')
        .eq('vendor_id', vendor.id).eq('grn_id', grnId)
      for (const b of (bills || []) as any[]) {
        const untouched = !(Number(b.amount_paid) > 0) && !(Number(b.credit_total) > 0) && !(Number(b.cn_expected_amount) > 0)
        if (untouched && Number(b.amount) !== want) {
          await admin.from('supplier_invoices').update({ amount: want }).eq('id', b.id).eq('vendor_id', vendor.id)
        }
      }
    }

    // Carry the TIN back to the supplier record so the next GRN inherits it
    // instead of asking the operator for the same number again.
    if (patch.supplier_tin && grn.supplier_id) {
      const { data: sup } = await admin.from('suppliers')
        .select('tin').eq('id', grn.supplier_id).eq('vendor_id', vendor.id).single()
      if (sup && !sup.tin) {
        await admin.from('suppliers').update({ tin: patch.supplier_tin })
          .eq('id', grn.supplier_id).eq('vendor_id', vendor.id)
      }
    }

    return NextResponse.json({
      success: true,
      message: `${grn.grn_number} invoice details saved` + (gapsLeft.length > 0 ? ` — still not claimable: ${vatPaperworkMessage(gapsLeft)}` : ' — input VAT is now claimable'),
      missingVatPaperwork: gapsLeft,
    })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
