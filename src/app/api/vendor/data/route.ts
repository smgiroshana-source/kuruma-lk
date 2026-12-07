import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAllRows } from '@/lib/fetchAll'
import { PAYROLL_FIRST_CYCLE_START } from '@/lib/payrollStart'
import { taxObligationsDue } from '@/lib/taxDeadlines'
import { isTransientAuthError } from '@/lib/authTransient'

export async function GET(req: NextRequest) {
  const supabase = await createServerSupabase()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  // A blip reaching Supabase Auth is not a logout — 503 keeps the person on
  // the page (src/lib/authTransient.ts). Only a real missing session is 401.
  if (!user) return isTransientAuthError(authErr)
    ? NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
    : NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const admin = createAdminClient()
  // .maybeSingle(): "no row" is an answer, a failed query is not — a database
  // hiccup used to read as "no shop for this login" (403) and log staff out.
  let { data: vendor, error: vErr } = await admin.from('vendors').select('*').eq('user_id', user.id).eq('status', 'approved').maybeSingle()
  if (vErr) return NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
  if (!vendor) {
    const { data: staffLink, error: sErr } = await admin.from('vendor_staff').select('*, vendor:vendors(*)').eq('user_id', user.id).eq('active', true).maybeSingle()
    if (sErr) return NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
    if (staffLink?.vendor) vendor = staffLink.vendor
  }
  if (!vendor) return NextResponse.json({ error: 'No vendor found' }, { status: 403 })

  // Check if this is a "quick" load (just vendor + stats, no products)
  const quick = req.nextUrl.searchParams.get('quick')

  // Picker catalogue: every product, but only the columns a picker needs and
  // no photos or history flags. The Money-in dialog, quick items, write-offs
  // and supplier returns used to pull the FULL load (863 KB, 2 s) to show a
  // list of names — one query, ~60 KB, and it is cacheable.
  if (req.nextUrl.searchParams.get('catalog') === '1') {
    const products = await fetchAllRows((from, to) => admin
      .from('products')
      .select('id, sku, name, category, make, model, condition, price, cost, cost_vat_rate, cost_includes_vat, quantity, product_type, show_in_money_in, is_active, parent_product_id, loc_store, loc_floor')
      .eq('vendor_id', vendor.id)
      .order('name').order('id')
      .range(from, to))
    const response = NextResponse.json({ vendor: { id: vendor.id, name: vendor.name }, products })
    response.headers.set('Cache-Control', 'private, max-age=20, stale-while-revalidate=60')
    return response
  }

  if (quick === '1') {
    // Fast path: vendor info + stats counts (no products loaded). Five
    // independent queries — one round trip, not five in a row.
    const [
      { count: totalProducts },
      { count: activeProducts },
      { count: totalSalesCount },
      { data: stockData },
      { data: salesTotals },
    ] = await Promise.all([
      admin.from('products').select('*', { count: 'exact', head: true }).eq('vendor_id', vendor.id),
      admin.from('products').select('*', { count: 'exact', head: true }).eq('vendor_id', vendor.id).eq('is_active', true),
      admin.from('sales').select('*', { count: 'exact', head: true }).eq('vendor_id', vendor.id).neq('payment_status', 'draft'),
      admin.from('products').select('quantity, price').eq('vendor_id', vendor.id).gt('quantity', 0),
      admin.from('sales').select('total').eq('vendor_id', vendor.id).neq('payment_status', 'voided').neq('payment_status', 'draft'),
    ])

    const totalStock = (stockData || []).reduce((s: number, p: any) => s + (p.quantity || 0), 0)
    const stockValue = (stockData || []).reduce((s: number, p: any) => s + ((p.price || 0) * (p.quantity || 0)), 0)
    const totalSales = (salesTotals || []).reduce((s: number, x: any) => s + parseFloat(x.total || 0), 0)

    const response = NextResponse.json({
      vendor,
      products: [], // Empty — products loaded separately
      stats: { totalProducts: totalProducts || 0, activeProducts: activeProducts || 0, totalStock, stockValue, totalSales, totalSalesCount: totalSalesCount || 0 }
    })
    response.headers.set('Cache-Control', 'private, max-age=15, stale-while-revalidate=30')
    return response
  }

  // Full load: vendor + all products (for Products tab)
  const PAGE_SIZE = 1000
  let products: any[] = []
  let from = 0
  while (true) {
    const { data } = await admin
      .from('products')
      .select('id, sku, name, description, category, make, model, model_code, year, condition, side, color, oem_code, cost, cost_vat_rate, cost_includes_vat, cost_is_estimate, price, quantity, min_stock_level, parent_product_id, show_price, is_active, vendor_id, created_at, loc_store, loc_floor, loc_sub1, loc_sub2, last_stock_confirmed_at, product_type, show_in_money_in, tyre_width, tyre_profile, tyre_rim, origin_country, images:product_images(id, url, sort_order, is_damage, damage_resolved_at)')
      .eq('vendor_id', vendor.id)
      // created_at is NOT unique (bulk imports share a timestamp). Without a
      // unique tiebreaker, ties have no defined order across .range() batches,
      // so offset pagination silently duplicates some rows and DROPS others —
      // dropped products then never appear in POS/stock. id makes it a total order.
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)
    if (!data || data.length === 0) break
    products = products.concat(data)
    if (data.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }

  // ── Which products can still be deleted ──────────────────────────────────
  // A product named on a sale, a GRN or a transfer cannot be removed —
  // Postgres refuses, because that record would be left pointing at nothing.
  // Work it out here so the Products table can offer Delete only where it can
  // actually work, instead of presenting a button that always fails.
  const [saleRefs, grnRefs, xferRefs] = await Promise.all([
    admin.from('sale_items').select('product_id, sales!inner(vendor_id)')
      .eq('sales.vendor_id', vendor.id).not('product_id', 'is', null),
    admin.from('grn_items').select('product_id, grns!inner(vendor_id)')
      .eq('grns.vendor_id', vendor.id).not('product_id', 'is', null),
    // A reversed transfer undid itself — it is not history and must not lock
    // the product, or a reversal would leave the operator no better off.
    admin.from('stock_transfers').select('from_product_id, to_product_id')
      .neq('status', 'reversed')
      .or(`from_vendor_id.eq.${vendor.id},to_vendor_id.eq.${vendor.id}`),
  ])
  const inHistory = new Set<string>()
  for (const r of (saleRefs.data || []) as any[]) inHistory.add(r.product_id)
  for (const r of (grnRefs.data  || []) as any[]) inHistory.add(r.product_id)
  for (const r of (xferRefs.data || []) as any[]) {
    if (r.from_product_id) inHistory.add(r.from_product_id)
    if (r.to_product_id)   inHistory.add(r.to_product_id)
  }

  // products.cost is one number; the shelf can hold more than one at once
  // (2 left at Rs.5,000, 4 just received at Rs.6,000). Flag every product
  // whose remaining stock actually spans more than one cost, with the
  // range, so the list can show "Rs.5,000–6,000" instead of a single figure
  // that can only ever be right for part of what's on the shelf (owner,
  // 2026-09-22). Full per-layer detail is fetched on demand when opened.
  const layerRows = await fetchAllRows((from, to) => admin
    .from('cost_layers')
    .select('product_id, unit_cost')
    .eq('vendor_id', vendor.id).gt('quantity_remaining', 0)
    .range(from, to))
  const costRange = new Map<string, { min: number; max: number; n: number }>()
  for (const l of layerRows) {
    const c = Math.round(Number(l.unit_cost) || 0)
    const e = costRange.get(l.product_id)
    if (!e) costRange.set(l.product_id, { min: c, max: c, n: 1 })
    else { e.min = Math.min(e.min, c); e.max = Math.max(e.max, c); e.n++ }
  }

  // First photo only. The list is drawn 50 rows at a time and every picker
  // shows one thumbnail; the full set is fetched from /api/vendor/images for
  // the rows someone actually opens (Edit, the sheet, Change Primary Images).
  // Sakura's list carried 21,000 photo links — 5 MB — for that.
  // Empty fields are left out of each row. On Sakura's 7,376 products the
  // nulls alone were 2 MB of a 7.5 MB list — a quarter of it was the word
  // "null". The client reads every field with ?? / || / == null, so a missing
  // key behaves exactly as null did. images and in_history are always sent.
  const compact = (row: any) => {
    const out: any = {}
    for (const k in row) { const v = row[k]; if (v !== null && v !== undefined && v !== '') out[k] = v }
    return out
  }
  products = products.map((p: any) => {
    // A damage photo (2026-10-01) never leads: the product's own photos first
    const sorted = (p.images || []).slice().sort((a: any, b: any) => (a.is_damage ? 1 : 0) - (b.is_damage ? 1 : 0) || (a.sort_order || 0) - (b.sort_order || 0))
    const damagePhotos = (p.images || []).filter((i: any) => i.is_damage && !i.damage_resolved_at).length
    const range = costRange.get(p.id)
    return {
      ...compact(p),
      // One flag rather than a separate id list — the products array is already
      // being sent, so this costs a boolean per row.
      in_history: inHistory.has(p.id),
      images: sorted.slice(0, 1),
      image_count: sorted.length,
      // Only when there are any — open (unrepaired) damage photos
      ...(damagePhotos > 0 ? { damage_photos: damagePhotos } : {}),
      // Only present when the shelf genuinely spans more than one cost —
      // most products have exactly one layer and need nothing extra here.
      ...(range && range.min !== range.max ? { cost_min: range.min, cost_max: range.max, cost_layer_count: range.n } : {}),
    }
  })

  const totalProducts = products.length
  const activeProducts = products.filter((p: any) => p.is_active).length
  const totalStock = products.reduce((sum: number, p: any) => sum + (p.quantity || 0), 0)
  const stockValue = products.reduce((sum: number, p: any) => sum + ((p.price || 0) * (p.quantity || 0)), 0)

  const { data: salesTotals } = await admin.from('sales').select('total').eq('vendor_id', vendor.id).neq('payment_status', 'voided').neq('payment_status', 'draft')
  const totalSales = (salesTotals || []).reduce((s: number, x: any) => s + parseFloat(x.total || 0), 0)
  const totalSalesCount = (salesTotals || []).length

  // ── Dashboard aggregates (folded into this existing call — no new endpoint) ──
  // WHEEL MART (lk_tax) only — its TabOverview is the sole consumer, so standard
  // vendors (Sakura) pay one settings read here instead of five aggregate queries.
  let dashboard: any = undefined
  const { data: vSettings } = await admin.from('vendor_settings')
    .select('invoice_mode').eq('vendor_id', vendor.id).maybeSingle()
  if (vSettings?.invoice_mode === 'lk_tax') {
    const colToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
    const todayStart = new Date(colToday + 'T00:00:00+05:30').toISOString()

    // Every query here is independent of the others — fire them together.
    // Sequential awaits made the dashboard wait on eight round trips.
    const [
      { data: todaySalesRows }, { data: cashSess }, { data: staleOpen }, { data: empRows },
      { data: creditRowsAll }, { data: payRows }, { data: dueRaises }, { count: grnDrafts },
      { data: payrollRuns }, { data: incomingRows },
    ] = await Promise.all([
      admin.from('sales')
        .select('total, customer_name, payment_method, created_at')
        .eq('vendor_id', vendor.id).neq('payment_status', 'voided').neq('payment_status', 'draft')
        .gte('created_at', todayStart).order('created_at', { ascending: false }),
      admin.from('cash_sessions')
        .select('status, expected_cash, opening_balance, opened_at').eq('vendor_id', vendor.id).eq('session_date', colToday).maybeSingle(),
      admin.from('cash_sessions')
        .select('session_date').eq('vendor_id', vendor.id).eq('status', 'open').lt('session_date', colToday)
        .order('session_date', { ascending: false }).limit(1),
      admin.from('employees').select('id').eq('vendor_id', vendor.id).eq('active', true).or(`left_on.is.null,left_on.gte.${colToday}`),
      admin.from('sales')
        .select('balance_due, customer_id, created_at, customer_name').eq('vendor_id', vendor.id)
        .neq('payment_status', 'voided').neq('payment_status', 'draft').gt('balance_due', 0),
      admin.from('supplier_invoices')
        .select('invoice_no, amount, amount_paid, credit_total, due_date, cn_expected_amount, cn_expected_since, supplier:suppliers(name)').eq('vendor_id', vendor.id).neq('status', 'paid'),
      admin.from('salary_increments')
        .select('effective_from, new_amount, employee:employees(name)')
        .eq('vendor_id', vendor.id).eq('status', 'scheduled').lte('effective_from', colToday)
        .order('effective_from'),
      admin.from('grns').select('id', { count: 'exact', head: true }).eq('vendor_id', vendor.id).eq('status', 'draft'),
      admin.from('payroll_runs').select('period, status').eq('vendor_id', vendor.id),
      // Stock another shop sent that nobody here has accepted (2026-10-01)
      admin.from('stock_transfers').select('quantity, transferred_at, from_product_name, from_vendor:vendors!stock_transfers_from_vendor_id_fkey(name)')
        .eq('to_vendor_id', vendor.id).eq('status', 'pending').order('transferred_at'),
    ])
    const todaySales = (todaySalesRows || []).reduce((s: number, x: any) => s + parseFloat(x.total || 0), 0)
    const recentActivity = (todaySalesRows || []).slice(0, 5).map((s: any) => ({
      time: s.created_at, customer: s.customer_name || 'Walk-in', amount: parseFloat(s.total || 0), method: s.payment_method || 'cash',
    }))

    // A drawer left open from a PREVIOUS day — reconciliation is unknown until
    // someone closes it, so the dashboard flags it loudly
    // Staff attendance progress for today (drives the daily-flow strip)
    const empIds = (empRows || []).map((e: any) => e.id)
    let attMarked = 0
    if (empIds.length > 0) {
      const { count } = await admin.from('staff_attendance')
        .select('id', { count: 'exact', head: true }).eq('date', colToday).in('employee_id', empIds)
      attMarked = count || 0
    }

    // TEMPORARY (owner, 2026-09-04): parts sold on credit to the shop's own
    // workshop are not a debt to chase — the two entities will settle through
    // the workshop billing system once it exists. Until then the workshop's
    // balance is kept out of Needs Attention, but still reported separately so
    // the money is not simply invisible. This block is WHEEL MART-only (it sits
    // inside the lk_tax branch), so Sakura's genuine credit to Macforce is
    // unaffected. Remove when workshop billing lands.
    const INTERNAL_CUSTOMERS = ['macforce auto engineering']
    const isInternal = (r: any) => INTERNAL_CUSTOMERS.includes(String(r.customer_name || '').trim().toLowerCase())
    const creditRows = (creditRowsAll || []).filter((r: any) => !isInternal(r))
    const creditInternalOwed = (creditRowsAll || []).filter(isInternal).reduce((s: number, x: any) => s + parseFloat(x.balance_due || 0), 0)
    const creditOwed = (creditRows || []).reduce((s: number, x: any) => s + parseFloat(x.balance_due || 0), 0)
    const creditCustomers = new Set((creditRows || []).map((r: any) => r.customer_id).filter(Boolean)).size
    // Oldest unpaid credit invoice → aging signal for the attention queue
    let creditOldestDays = 0, creditOldestName = ''
    for (const r of (creditRows || [])) {
      const days = Math.floor((Date.now() - new Date(r.created_at).getTime()) / 86400000)
      if (days > creditOldestDays) { creditOldestDays = days; creditOldestName = r.customer_name || '' }
    }

    let payablesDue = 0, payOverdueCount = 0, payOldestDays = 0
    // Balances waiting on a supplier's credit note (2026-09-30): not money to
    // pay and never overdue, but chased until the note is entered
    const cnExpected = { count: 0, amount: 0, oldestDays: 0, supplier: '' }
    for (const inv of (payRows || [])) {
      const owedHere = parseInt(inv.amount || 0) - parseInt(inv.amount_paid || 0) - parseInt(inv.credit_total || 0)
      const cnHere = Math.min(parseInt((inv as any).cn_expected_amount || 0), Math.max(0, owedHere))
      if (cnHere > 0) {
        cnExpected.count++; cnExpected.amount += cnHere
        const waited = (inv as any).cn_expected_since ? Math.floor((Date.now() - new Date((inv as any).cn_expected_since).getTime()) / 86400000) : 0
        if (waited >= cnExpected.oldestDays) { cnExpected.oldestDays = waited; cnExpected.supplier = (inv as any).supplier?.name || '' }
      }
      payablesDue += owedHere - cnHere
      if (owedHere - cnHere <= 0) continue
      // Opening balances carry no real due date — they are what was owed when
      // the system started, dated the day they were entered. Counting them as
      // overdue turns a one-off migration artefact into a permanent red alert
      // that never clears and trains everyone to ignore the panel. They still
      // show as owed in Suppliers & Payables, which is where they belong.
      if (inv.invoice_no === 'OPENING-BALANCE') continue
      if (inv.due_date && inv.due_date < colToday) {
        payOverdueCount++
        const days = Math.floor((Date.now() - new Date(inv.due_date).getTime()) / 86400000)
        if (days > payOldestDays) payOldestDays = days
      }
    }

    // Salary rises whose month has arrived. The whole point of scheduling one
    // is that nobody remembers it a year later.
    const salaryRaisesDue = (dueRaises || []).length
    const salaryRaiseName = ((dueRaises || [])[0] as any)?.employee?.name || ''

    // Salary cycles that have ended (25th → 24th, keyed by the month they end
    // in) without being marked paid. Starts with the first cycle the system
    // pays — earlier months were paid on paper. One entry per month, so a
    // skipped month can't be hidden by the next one ending.
    const payrollUnpaid: { period: string; endDate: string; draft: boolean }[] = []
    if (empIds.length > 0) {
      const addMonth = (ym: string, n: number) => {
        const [yy, mm] = ym.split('-').map(Number)
        const t = new Date(Date.UTC(yy, mm - 1 + n, 1))
        return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
      }
      const firstPeriod = addMonth(PAYROLL_FIRST_CYCLE_START.slice(0, 7), 1)
      const lastEnded = Number(colToday.slice(8, 10)) >= 25 ? colToday.slice(0, 7) : addMonth(colToday.slice(0, 7), -1)
      const runStatus = new Map((payrollRuns || []).map((r: any) => [r.period, r.status]))
      for (let p = firstPeriod; p <= lastEnded; p = addMonth(p, 1)) {
        const st = runStatus.get(p)
        if (st !== 'paid') payrollUnpaid.push({ period: p, endDate: `${p}-24`, draft: st === 'draft' })
      }
    }

    // Stock in transit to us: off the sender's shelf, on nobody's until accepted.
    // 145743 waited from 27 Aug to 1 Oct unseen — this keeps it in view.
    const incomingWaiting = (incomingRows || []).length ? {
      lines: (incomingRows || []).length,
      units: (incomingRows || []).reduce((t: number, r: any) => t + (Number(r.quantity) || 0), 0),
      oldestDays: Math.floor((Date.now() - new Date((incomingRows as any[])[0].transferred_at).getTime()) / 86400000),
      from: (incomingRows as any[])[0].from_vendor?.name || 'another shop',
      sample: (incomingRows as any[])[0].from_product_name || '',
    } : null

    // VAT / SSCL deadlines within a week, or past, not yet ticked Done
    // (src/lib/taxDeadlines.ts). Asked only when something is due — most days
    // nothing is, and this costs no query.
    let taxDue = taxObligationsDue(colToday)
    if (taxDue.length > 0) {
      const { data: doneRows, error: doneErr } = await admin.from('tax_obligations_done')
        .select('kind, period').eq('vendor_id', vendor.id).in('period', [...new Set(taxDue.map(t => t.period))])
      if (doneErr) console.error('tax_obligations_done:', doneErr.message)
      const done = new Set((doneRows || []).map((r: any) => `${r.kind}|${r.period}`))
      taxDue = taxDue.filter(t => !done.has(`${t.kind}|${t.period}`))
    }

    dashboard = {
      taxDue,
      todaySales, todayCount: (todaySalesRows || []).length,
      cashSession: cashSess ? { status: cashSess.status, expected: parseInt(cashSess.expected_cash ?? cashSess.opening_balance ?? 0), openedAt: cashSess.opened_at || null } : null,
      staleOpenSessionDate: staleOpen?.[0]?.session_date || null,
      attendance: { marked: attMarked, total: empIds.length },
      creditOwed, creditCustomers, creditOldestDays, creditOldestName, creditInternalOwed,
      payables: { due: payablesDue, overdueCount: payOverdueCount, oldestDays: payOldestDays },
      cnExpected,
      salaryRaisesDue, salaryRaiseName, payrollUnpaid, incomingWaiting,
      grnDrafts: grnDrafts || 0,
      recentActivity,
    }
  }

  // Storefront WhatsApp / Call taps for this shop, last 90 days (2026-12-07;
  // written by /api/analytics/tap). Both shops. Read in this load the
  // dashboard already makes — no extra function call. A failed read (e.g.
  // before supabase-contact-taps.sql) leaves the card hidden, never the page.
  let contactTaps: any = null
  {
    const colToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
    const dayStart = (d: string) => Date.parse(d + 'T00:00:00+05:30')
    const daysBack = (n: number) => new Date(dayStart(colToday) - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
    // 90 days, paged past PostgREST's 1,000-row cap (owner, 2026-12-07: the
    // card shows Today / 30 days / 90 days).
    let tapRows: any[] | null = null
    try {
      tapRows = await fetchAllRows((from, to) => (admin.from('contact_taps') as any)
        .select('id, kind, visitor, created_at, product_id, product:products(name, sku)')
        .eq('vendor_id', vendor.id).gte('created_at', new Date(dayStart(daysBack(89))).toISOString())
        .order('id').range(from, to))
    } catch (e: any) { console.error('contact_taps:', e?.message || e) }
    if (tapRows) {
      const rows = (tapRows || []).map((r: any) => ({ ...r, day: new Date(r.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }) }))
      const sum = (from: string) => {
        const rs = rows.filter(r => r.day >= from)
        return {
          whatsapp: rs.filter(r => r.kind === 'whatsapp').length,
          call: rs.filter(r => r.kind === 'call').length,
          // visitor changes daily, so this counts person-days, not taps
          people: new Set(rs.map((r, i) => r.visitor ? `${r.day}|${r.visitor}` : `x${i}`)).size,
        }
      }
      const byProduct = new Map<string, { name: string; sku: string; whatsapp: number; call: number }>()
      const from30 = daysBack(29)
      for (const r of rows) {
        if (!r.product_id || r.day < from30) continue
        const e = byProduct.get(r.product_id) || { name: r.product?.name || 'A removed part', sku: r.product?.sku || '', whatsapp: 0, call: 0 }
        if (r.kind === 'whatsapp') e.whatsapp++; else e.call++
        byProduct.set(r.product_id, e)
      }
      contactTaps = {
        today: sum(colToday), month: sum(from30), quarter: sum(daysBack(89)),
        days: Array.from({ length: 14 }, (_, i) => { const d = daysBack(13 - i); return { day: d, taps: rows.filter(r => r.day === d).length } }),
        top: [...byProduct.entries()].map(([id, e]) => ({ id, ...e })).sort((a, b) => (b.whatsapp + b.call) - (a.whatsapp + a.call)).slice(0, 5),
      }
    }
  }

  const response = NextResponse.json({
    vendor,
    products,
    stats: { totalProducts, activeProducts, totalStock, stockValue, totalSales, totalSalesCount },
    dashboard,
    contactTaps,
  })
  response.headers.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=60')
  return response
}
