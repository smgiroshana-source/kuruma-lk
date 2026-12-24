import { BILL_ROUNDING_RS } from '@/lib/supplierBalance'
import { NextRequest, NextResponse } from 'next/server'
import { roleAllows, forbidden, pgSafe, isUUID, MAX_UPLOAD_BYTES } from '@/lib/security'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { round2 } from '@/lib/money2'
import { frozenPeriodMessage, lockedAmong } from '@/lib/taxRates'
import { quarterMonthsFrom, supplierNoteVatMonth } from '@/lib/vatClaim'
// One rule for settling an invoice, shared with the supplier-returns route,
// which raises a credit note when goods go back.
import { recomputeSupplierInvoice as recomputeInvoice } from '@/lib/supplierInvoice'
import { nextDiscNo, NO_NOTE_REMARK } from '@/lib/supplierDiscount'

// ─────────────────────────────────────────────────────────────────────────────
// Credit notes received FROM suppliers — settlement and quantity discounts,
// price adjustments, overcharges.
//
// Recorded exactly as the supplier's document reads, never computed. Suppliers
// round differently, discount only part of an invoice, and sometimes issue a
// note with no VAT at all. The claim has to match their paper, because that is
// what IRD cross-checks.
//
// A credit note is NOT a payment. It reduces what is owed without any cash
// moving, so it must never touch the drawer or the cash session — booking it
// as a payment would put phantom money into the day's reconciliation.
// ─────────────────────────────────────────────────────────────────────────────

async function getVendor() {
  const supabase = await createServerSupabase()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  const { data: vendor } = await admin.from('vendors').select('*').eq('user_id', user.id).eq('status', 'approved').single()
  if (vendor) return { vendor, userId: user.id, callerRole: 'owner' as string }
  const { data: staffLink } = await admin.from('vendor_staff').select('*, vendor:vendors(*)').eq('user_id', user.id).eq('active', true).single()
  if (staffLink?.vendor) return { vendor: staffLink.vendor, userId: user.id, callerRole: (staffLink.role || 'cashier') as string }
  return null
}

const r0 = (n: any) => Math.round(Number(n) || 0)


// ─── GET ──────────────────────────────────────────────────────────────────────
export async function GET(req: NextRequest) {
  const auth = await getVendor()
  if (!auth) return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
  const admin = createAdminClient()
  const supplierId = req.nextUrl.searchParams.get('supplier_id')
  const invoiceId = req.nextUrl.searchParams.get('invoice_id')

  let q = admin.from('supplier_credit_notes')
    .select('*, supplier:suppliers(name, supplier_code, tin)')
    .eq('vendor_id', auth.vendor.id)
    .order('credit_note_date', { ascending: false })
  if (supplierId) q = q.eq('supplier_id', supplierId)
  if (invoiceId) q = q.eq('supplier_invoice_id', invoiceId)

  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ creditNotes: data || [] })
}

// ─── POST ─────────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const auth = await getVendor()
  if (!auth) return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
  const { vendor, userId } = auth
  const admin = createAdminClient()
  const body = await req.json()
  const { action } = body
  // Destructive actions are owner/manager only. Any active login — a cashier
  // included — could do these before the 2026-09-02 review.
  const DESTRUCTIVE = new Set(['delete'])
  if (DESTRUCTIVE.has(action) && !roleAllows((auth as any).callerRole, ['owner', 'manager'])) return forbidden(action, ['owner', 'manager'])

  if (action === 'create') {
    const {
      supplierId, supplierInvoiceId, creditNoteNo, creditNoteDate,
      invoiceNo, invoiceDate, reason, remarks, netAmount, vatAmount,
    } = body
    // The supplier gave a discount and has confirmed no credit note will
    // follow (owner, 2026-09-30: Richard Pieris' 5% early-payment discount).
    // Only for a discount confirmed like that — one still waiting on a note
    // is left open on the invoice until the note arrives, so it is never missed.
    const noCreditNote = body.noCreditNote === true

    if (!supplierId) return NextResponse.json({ error: 'Pick the supplier who gave the credit' }, { status: 400 })
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(creditNoteDate || ''))) return NextResponse.json({ error: 'The date is required' }, { status: 400 })

    const net = r0(netAmount)
    const vat = r0(vatAmount)
    // As printed on the supplier's note — Schedule 04 carries these to the cent
    const docNet = round2(netAmount), docVat = round2(vatAmount)
    if (net <= 0) return NextResponse.json({ error: 'The credited amount must be more than zero' }, { status: 400 })
    if (vat < 0) return NextResponse.json({ error: 'VAT cannot be negative' }, { status: 400 })
    if (vat > net) return NextResponse.json({ error: `VAT (${vat}) is larger than the credited value (${net}) — check the note` }, { status: 400 })
    // No note, no VAT adjustment: the tax invoice stands as issued, which is
    // what the supplier declares and what IRD matches the claim against
    if (noCreditNote && vat !== 0) return NextResponse.json({ error: 'A discount with no credit note carries no VAT — the input VAT stays as invoiced' }, { status: 400 })
    // A note with VAT reduces input VAT in the month it is dated — never a
    // finalised one (owner, 2026-11-13). The VAT period is the quarter, so a
    // note for a finalised month goes in the next open month of the same
    // quarter, its printed date unchanged (accountant, 2026-12-24).
    const noteMonth = String(creditNoteDate).slice(0, 7)
    let vatPeriod: string | null = null
    if (vat > 0) {
      const months = quarterMonthsFrom(creditNoteDate)
      const locked = await lockedAmong(admin, vendor.id, months)
      const open = months.find(m => !locked.includes(m))
      if (!open) {
        return NextResponse.json({
          error: `This note is dated ${creditNoteDate}, and every month left in that VAT quarter (${months.join(', ')}) is finalised (locked). Ask the owner: a month has to be unlocked, or the accountant has to say how to declare it.`,
        }, { status: 409 })
      }
      if (open !== noteMonth) vatPeriod = open
    }

    const { data: sup } = await admin.from('suppliers')
      .select('id, name, vat_registered').eq('id', supplierId).eq('vendor_id', vendor.id).single()
    if (!sup) return NextResponse.json({ error: 'Supplier not found' }, { status: 404 })

    // A VAT-registered supplier's credit note is a legal document with its own
    // number, and Schedule 04 lists it — so it has to be entered.
    //
    // A supplier who isn't registered often gives a discount with no paperwork
    // at all: "take 5% off". Demanding a note number there is asking for a
    // thing that doesn't exist, so an internal reference is issued instead —
    // the record still needs an identifier to be quotable and auditable.
    let noteNo = noCreditNote ? '' : String(creditNoteNo || '').trim()
    if (!noteNo) {
      if (sup.vat_registered && !noCreditNote) {
        return NextResponse.json({
          error: `${sup.name} is VAT-registered, so their credit note has a number on it — Schedule 04 lists it. Copy it off the note.`,
        }, { status: 400 })
      }
      noteNo = await nextDiscNo(admin, vendor.id)
    }

    // A goods return records its own supplier credit note. The same note
    // number arriving here too would double the Schedule 04 reduction and
    // double-credit the payable.
    const { data: onReturn } = await admin.from('supplier_returns')
      .select('return_no').eq('vendor_id', vendor.id).eq('supplier_id', supplierId)
      .eq('supplier_credit_note_no', noteNo).maybeSingle()
    if (onReturn) {
      return NextResponse.json({
        error: `${noteNo} is already recorded against supplier return ${onReturn.return_no}. Entering it again would claim the VAT reduction twice.`,
      }, { status: 409 })
    }

    if (supplierInvoiceId) {
      const { data: inv } = await admin.from('supplier_invoices')
        .select('id, amount, amount_paid, credit_total').eq('id', supplierInvoiceId).eq('vendor_id', vendor.id).single()
      if (!inv) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
      // Credits plus payments can never exceed the invoice — that would mean
      // the supplier owes us money, which is a refund, not a credit note.
      const room = Number(inv.amount || 0) - Number(inv.amount_paid || 0) - Number(inv.credit_total || 0)
      // Rs.1 over is their cents rounding up, not too much credit
      if (net + vat > room + BILL_ROUNDING_RS) {
        return NextResponse.json({
          error: `This note credits Rs.${(net + vat).toLocaleString()} but only Rs.${room.toLocaleString()} is left outstanding on that invoice. Check you picked the right invoice.`,
        }, { status: 400 })
      }
    }

    const { data: created, error } = await admin.from('supplier_credit_notes').insert({
      vendor_id:           vendor.id,
      supplier_id:         supplierId,
      supplier_invoice_id: supplierInvoiceId || null,
      credit_note_no:      noteNo,
      credit_note_date:    creditNoteDate,
      invoice_no:          String(invoiceNo || '').trim() || null,
      invoice_date:        invoiceDate || null,
      reason:              reason || 'discount',
      remarks:             [noCreditNote ? NO_NOTE_REMARK : '', String(remarks || '').trim()].filter(Boolean).join(' · ') || null,
      net_amount:          net,
      vat_amount:          vat,
      total_amount:        net + vat,
      doc_net:             docNet,
      doc_vat:             docVat,
      ...(vatPeriod ? { vat_period: vatPeriod } : {}),
      created_by:          userId,
    }).select().single()

    if (error) {
      if (/supplier_credit_notes_unique_no/.test(error.message)) {
        return NextResponse.json({ error: `${noteNo} has already been recorded for ${sup.name}.` }, { status: 409 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (supplierInvoiceId) {
      // The note the bill was waiting for has come: whatever it didn't cover
      // is ordinary money owed again, so a short note gets noticed
      if (!noCreditNote) {
        await admin.from('supplier_invoices').update({ cn_expected_amount: null, cn_expected_since: null, cn_expected_by: null })
          .eq('id', supplierInvoiceId).eq('vendor_id', vendor.id)
      }
      await recomputeInvoice(admin, vendor.id, supplierInvoiceId)
    }

    return NextResponse.json({
      ok: true, creditNote: created,
      message: `${created.credit_note_no} recorded — Rs.${(net + vat).toLocaleString()} off what you owe${vat > 0 ? `, input VAT reduced by Rs.${vat.toLocaleString()}${vatPeriod ? ` in ${vatPeriod}, because ${noteMonth} is already finalised` : ''}` : ''}`,
    })
  }

  if (action === 'delete') {
    const { creditNoteId } = body
    if (!creditNoteId) return NextResponse.json({ error: 'creditNoteId required' }, { status: 400 })
    const { data: note } = await admin.from('supplier_credit_notes')
      .select('id, supplier_invoice_id, credit_note_no, credit_note_date, vat_amount, vat_period').eq('id', creditNoteId).eq('vendor_id', vendor.id).single()
    if (!note) return NextResponse.json({ error: 'Credit note not found' }, { status: 404 })
    if (Number(note.vat_amount) > 0) {
      const frozen = await frozenPeriodMessage(admin, vendor.id, [supplierNoteVatMonth(note)], `Removing ${note.credit_note_no}`)
      if (frozen) return NextResponse.json({ error: frozen }, { status: 409 })
    }

    const { error } = await admin.from('supplier_credit_notes').delete().eq('id', creditNoteId).eq('vendor_id', vendor.id)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (note.supplier_invoice_id) await recomputeInvoice(admin, vendor.id, note.supplier_invoice_id)

    return NextResponse.json({ ok: true, message: `${note.credit_note_no} removed — the payable and the VAT claim go back` })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
