'use client'
import { supplierBillOwed, leftAfterRounding, BILL_ROUNDING_RS } from '@/lib/supplierBalance'
import { colomboToday } from '@/lib/dates'
import SupplierForm from './SupplierForm'
import { useState, useEffect } from 'react'
import SupplierPaymentsList from './SupplierPaymentsList'

type Props = {
  vendor: any
  showToast: (msg: string) => void
  staffRole?: string
}

function formatRs(amount: number): string {
  return 'Rs. ' + Math.round(amount).toLocaleString('en-LK', { maximumFractionDigits: 0 })
}

function todayStr(): string {
  return colomboToday()
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function daysBetween(from: string, to: string): number {
  return Math.floor((new Date(to).getTime() - new Date(from).getTime()) / 86400000)
}

function statusBadge(status: string) {
  const map: Record<string, string> = {
    paid: 'bg-emerald-100 text-emerald-700',
    partial: 'bg-blue-100 text-blue-700',
    unpaid: 'bg-amber-100 text-amber-700',
    overdue: 'bg-red-100 text-red-700',
  }
  return (
    <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full capitalize ${map[status] ?? 'bg-slate-100 text-slate-600'}`}>
      {status}
    </span>
  )
}


const BLANK_INVOICE = {
  invoice_no: '',
  invoice_date: todayStr(),
  due_date: '',
  amount: '',
  notes: '',
}

// Fields copied straight off the supplier's document — never derived. They
// round differently, discount part of an invoice, and sometimes issue a note
// with no VAT at all; the claim has to match their paper.
const BLANK_CREDIT_NOTE = {
  creditNoteNo: '', creditNoteDate: todayStr(),
  invoiceNo: '', invoiceDate: '',
  reason: 'discount', remarks: '',
  netAmount: '' as string, vatAmount: '' as string,
}

const CREDIT_REASONS: Array<{ v: string; l: string }> = [
  { v: 'discount',         l: 'Settlement / quantity discount' },
  { v: 'price_adjustment', l: 'Price adjustment' },
  { v: 'overcharge',       l: 'Overcharged on the invoice' },
  { v: 'goods_returned',   l: 'Goods returned' },
  { v: 'other',            l: 'Other' },
]

const BLANK_PAYMENT = {
  amount: '',
  payment_date: todayStr(),
  method: 'Cash',
  reference: '',
  notes: '',
  // Early-payment discount the supplier confirmed will get no credit note
  discount: '',
  discountConfirmed: false,
  // When a balance is left: 'later' (still owed) or 'credit_note' (the
  // supplier is sending one — marked, kept out of overdue, chased)
  shortReason: '' as '' | 'later' | 'credit_note',
}

export default function TabSuppliers({ vendor, showToast, staffRole }: Props) {
  // ── view state ────────────────────────────────────────────────────────────
  const [view, setView] = useState<'list' | 'invoices'>('list')
  const [selectedSupplier, setSelectedSupplier] = useState<any | null>(null)

  // ── data ──────────────────────────────────────────────────────────────────
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [invoices, setInvoices] = useState<any[]>([])
  const [loading, setLoading] = useState(false)

  // ── modal open states ────────────────────────────────────────────────────
  const [showAddSupplier, setShowAddSupplier] = useState(false)
  // Editing lived only on Stock → Suppliers, so this screen — the one called
  // "Suppliers" — could create a supplier but never correct one.
  const [editingSupplier, setEditingSupplier] = useState<any>(null)
  const [creditNoteFor, setCreditNoteFor] = useState<any>(null)
  const [creditForm, setCreditForm] = useState({ ...BLANK_CREDIT_NOTE })
  const [creditSaving, setCreditSaving] = useState(false)
  // Standard rate from config, never hardcoded. Used to PRE-FILL the VAT on a
  // credit note and to sanity-check what was typed — never to overrule the
  // supplier's document, which is what IRD cross-checks.
  const [vatRate, setVatRate] = useState(18)
  // Once the operator touches the VAT box, stop auto-filling it: a note on
  // zero-rated goods, or on a mix of rates, is not 18% of the sub-total.
  const [vatTouched, setVatTouched] = useState(false)
  // A discount the supplier has confirmed will never get a credit note.
  // Anything still waiting on a note stays open on the invoice instead.
  const [noNote, setNoNote] = useState(false)
  const [showAddInvoice, setShowAddInvoice] = useState(false)
  const [showRecordPayment, setShowRecordPayment] = useState<any | null>(null)
  // Pay the supplier ahead of any invoice — sits on their account, settles the next bills
  const [showPrepay, setShowPrepay] = useState(false)

  // ── filters ───────────────────────────────────────────────────────────────
  const [showIncludePaid, setShowIncludePaid] = useState(false)

  // ── form states ───────────────────────────────────────────────────────────
  const [newInvoice, setNewInvoice] = useState({ ...BLANK_INVOICE })
  const [newPayment, setNewPayment] = useState({ ...BLANK_PAYMENT })
  // 8-digit payment confirmation overlay: {no, kind: 'cheque'|'bank', supplier, amount, reference, date}
  const [paySlip, setPaySlip] = useState<any>(null)
  const [saving, setSaving] = useState(false)

  // ── effects ───────────────────────────────────────────────────────────────
  useEffect(() => { fetchSuppliers() }, [])

  useEffect(() => {
    if (selectedSupplier) fetchInvoices(selectedSupplier.id)
  }, [selectedSupplier, showIncludePaid])

  // ── fetch helpers ─────────────────────────────────────────────────────────
  async function fetchSuppliers() {
    setLoading(true)
    try {
      const res = await fetch(`/api/vendor/suppliers?vendor_id=${vendor.id}`)
      if (!res.ok) throw new Error('Failed to load suppliers')
      const data = await res.json()
      setSuppliers(data.suppliers ?? data ?? [])
    } catch (e: any) {
      showToast(e.message ?? 'Error loading suppliers')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/vendor/tax-config')
        if (r.ok) { const j = await r.json(); if (j.config?.vat_rate != null) setVatRate(parseFloat(j.config.vat_rate)) }
      } catch {}
    })()
  }, [])

  async function saveCreditNote() {
    if (!creditNoteFor || !selectedSupplier) return
    setCreditSaving(true)
    try {
      const r = await fetch('/api/vendor/supplier-credit-notes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          supplierId: selectedSupplier.id,
          supplierInvoiceId: creditNoteFor.id,
          ...creditForm,
          netAmount: Number(creditForm.netAmount),
          vatAmount: noNote ? 0 : Number(creditForm.vatAmount || 0),
          ...(noNote ? { creditNoteNo: '', noCreditNote: true } : {}),
        }),
      })
      const j = await r.json()
      if (j.ok) {
        showToast('✅ ' + j.message)
        setCreditNoteFor(null)
        await fetchInvoices(selectedSupplier.id)
        await fetchSuppliers()
      } else showToast('⚠️ ' + (j.error || 'Could not save'))
    } catch { showToast('Network error') }
    setCreditSaving(false)
  }

  async function fetchInvoices(supplierId: string) {
    setLoading(true)
    try {
      const res = await fetch(
        `/api/vendor/supplier-invoices?vendor_id=${vendor.id}&supplier_id=${supplierId}&include_paid=${showIncludePaid}`
      )
      if (!res.ok) throw new Error('Failed to load invoices')
      const data = await res.json()
      setInvoices(data.invoices ?? data ?? [])
    } catch (e: any) {
      showToast(e.message ?? 'Error loading invoices')
    } finally {
      setLoading(false)
    }
  }

  // ── actions ───────────────────────────────────────────────────────────────
  async function handleAddInvoice() {
    if (!newInvoice.invoice_no.trim()) { showToast('Invoice number is required'); return }
    if (!newInvoice.amount || Number(newInvoice.amount) <= 0) { showToast('Amount must be > 0'); return }
    if (!newInvoice.due_date) { showToast('Due date is required'); return }
    setSaving(true)
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_invoice',
          vendor_id: vendor.id,
          supplier_id: selectedSupplier.id,
          ...newInvoice,
          amount: Math.round(Number(newInvoice.amount)),
        }),
      })
      if (!res.ok) { const d = await res.json(); throw new Error(d.error ?? 'Failed to add invoice') }
      showToast('Invoice added')
      setShowAddInvoice(false)
      setNewInvoice({ ...BLANK_INVOICE })
      await fetchInvoices(selectedSupplier.id)
      await fetchSuppliers()
    } catch (e: any) {
      showToast(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePrepayment() {
    if (!selectedSupplier) return
    const amt = Math.round(Number(newPayment.amount))
    if (!amt || amt <= 0) { showToast('Amount must be > 0'); return }
    if (String(newPayment.method).toLowerCase().includes('cheque') && !newPayment.reference.trim()) {
      showToast('⚠️ Enter the cheque number — a cheque without one cannot be traced'); return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'record_prepayment', vendor_id: vendor.id, supplier_id: selectedSupplier.id, ...newPayment, amount: amt }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? 'Failed to record prepayment')
      if (d.confirm_no) {
        setPaySlip({ no: d.confirm_no, kind: d.confirm_kind, supplier: selectedSupplier.name, amount: amt, reference: newPayment.reference, date: newPayment.payment_date })
      } else {
        showToast(d.applied > 0 ? `Recorded — Rs.${Number(d.applied).toLocaleString()} settled open invoices, Rs.${Number(d.advance_balance).toLocaleString()} left on account` : `Recorded — Rs.${Number(d.advance_balance).toLocaleString()} on account for the next invoice`)
      }
      setShowPrepay(false)
      setNewPayment({ ...BLANK_PAYMENT })
      await fetchSuppliers()
      await fetchInvoices(selectedSupplier.id)
    } catch (e: any) {
      showToast(e.message)
    } finally {
      setSaving(false)
    }
  }

  // A part-paid bill whose balance the supplier will cancel with a credit
  // note (2026-09-30): not money to pay, chased until the note is entered
  async function handleToggleCn(inv: any, on: boolean) {
    setSaving(true)
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_cn_expected', invoice_id: inv.id, expected: on }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? 'Could not update the bill')
      showToast(on ? `${inv.invoice_no}: waiting for the supplier's credit note` : `${inv.invoice_no}: back to money owed`)
      await fetchSuppliers()
      await fetchInvoices(selectedSupplier.id)
    } catch (e: any) {
      showToast(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleApplyAdvance(inv: any) {
    setSaving(true)
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'apply_advance', vendor_id: vendor.id, invoice_id: inv.id }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? 'Could not apply')
      showToast(`Rs.${Number(d.applied).toLocaleString()} applied from prepayment` + (d.remaining > 0 ? ` — Rs.${Number(d.remaining).toLocaleString()} still due` : ' — invoice settled'))
      await fetchSuppliers()
      await fetchInvoices(selectedSupplier.id)
    } catch (e: any) {
      showToast(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleRecordPayment() {
    const invoice = showRecordPayment
    if (!invoice) return
    // Credit notes already came off the bill
    const balance = supplierBillOwed(invoice)
    const amt = Math.round(Number(newPayment.amount) || 0)
    const disc = Math.round(Number(newPayment.discount) || 0)
    if (amt < 0 || disc < 0) { showToast('Amounts cannot be negative'); return }
    if (amt <= 0 && disc <= 0) { showToast('Payment amount must be > 0'); return }
    if (disc > 0 && !newPayment.discountConfirmed) { showToast('⚠️ Tick that the supplier confirmed no credit note — if a note is coming, record it when it arrives'); return }
    if (amt + disc > balance) { showToast(`Payment + discount is more than the balance of ${formatRs(balance)}`); return }
    if (leftAfterRounding(balance - amt - disc) > 0 && !newPayment.shortReason) { showToast(`Say why ${formatRs(balance - amt - disc)} is left — pay later, or a credit note coming`); return }
    if (amt > 0 && String(newPayment.method).toLowerCase().includes('cheque') && !newPayment.reference.trim()) {
      showToast('⚠️ Enter the cheque number — a cheque without one cannot be traced'); return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'record_payment',
          vendor_id: vendor.id,
          invoice_id: invoice.id,
          // Required by the API and never sent before — every payment 400'd
          supplier_id: invoice.supplier_id || selectedSupplier?.id,
          ...newPayment,
          amount: amt,
          discount: disc,
          discount_no_credit_note: disc > 0 && newPayment.discountConfirmed,
          short_reason: leftAfterRounding(balance - amt - disc) > 0 ? newPayment.shortReason : 'later',
        }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? 'Failed to record payment')
      if (d.discount_no) showToast(`✅ ${amt > 0 ? 'Payment recorded · ' : ''}discount ${formatRs(disc)} recorded as ${d.discount_no}`)
      // Cheque/bank payments come back with the 8-digit confirmation number —
      // show it full-screen for the operator to copy (slip or transfer remarks)
      if (d.confirm_no && amt > 0) {
        setPaySlip({ no: d.confirm_no, kind: d.confirm_kind, supplier: selectedSupplier?.name || invoice.supplier_name || '', amount: amt, reference: newPayment.reference, date: newPayment.payment_date })
      } else if (!d.discount_no) {
        showToast('Payment recorded')
      }
      setShowRecordPayment(null)
      setNewPayment({ ...BLANK_PAYMENT })
      await fetchInvoices(selectedSupplier.id)
      await fetchSuppliers()
    } catch (e: any) {
      showToast(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteInvoice(inv: any) {
    if (!confirm(`Delete invoice ${inv.invoice_no}? This cannot be undone.`)) return
    try {
      const res = await fetch('/api/vendor/supplier-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_invoice', vendor_id: vendor.id, invoice_id: inv.id }),
      })
      if (!res.ok) { const d = await res.json(); throw new Error(d.error ?? 'Failed to delete invoice') }
      showToast('Invoice deleted')
      await fetchInvoices(selectedSupplier.id)
      await fetchSuppliers()
    } catch (e: any) {
      showToast(e.message)
    }
  }

  // ── derived data ──────────────────────────────────────────────────────────
  function agingBuckets(invList: any[]) {
    const today = todayStr()
    let current = 0, b30 = 0, b60 = 0, b60plus = 0
    for (const inv of invList) {
      if (inv.status === 'paid') continue
      const balance = supplierBillOwed(inv)
      if (balance <= 0) continue
      const overdueDays = daysBetween(inv.due_date, today)
      if (overdueDays <= 0) current += balance
      else if (overdueDays <= 30) b30 += balance
      else if (overdueDays <= 60) b60 += balance
      else b60plus += balance
    }
    return { current, b30, b60, b60plus }
  }

  const hasUnpaid = invoices.some(i => i.status !== 'paid')
  const aging = agingBuckets(invoices)

  // ── open invoice date sync ────────────────────────────────────────────────
  function handleInvoiceDateChange(date: string) {
    const terms = selectedSupplier?.payment_terms ?? 30
    setNewInvoice(prev => ({
      ...prev,
      invoice_date: date,
      due_date: addDays(date, terms),
    }))
  }

  // initialise due_date when modal opens
  function openAddInvoiceModal() {
    const terms = selectedSupplier?.payment_terms ?? 30
    setNewInvoice({
      ...BLANK_INVOICE,
      invoice_date: todayStr(),
      due_date: addDays(todayStr(), terms),
    })
    setShowAddInvoice(true)
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div>
      {view === 'list' ? (
        <SupplierListView
          suppliers={suppliers}
          loading={loading}
          onAddSupplier={() => setShowAddSupplier(true)}
          onSelectSupplier={(s) => {
            setSelectedSupplier(s)
            setView('invoices')
          }}
          onEditSupplier={(s) => setEditingSupplier(s)}
        />
      ) : (
        <InvoiceListView
          supplier={suppliers.find((x: any) => x.id === selectedSupplier?.id) || selectedSupplier}
          invoices={invoices}
          loading={loading}
          showIncludePaid={showIncludePaid}
          onToggleIncludePaid={() => setShowIncludePaid(p => !p)}
          onBack={() => { setView('list'); setSelectedSupplier(null); setInvoices([]) }}
          onAddInvoice={openAddInvoiceModal}
          onPay={(inv) => { setShowRecordPayment(inv); setNewPayment({ ...BLANK_PAYMENT }) }}
          onPrepay={() => { setNewPayment({ ...BLANK_PAYMENT }); setShowPrepay(true) }}
          onApplyAdvance={handleApplyAdvance}
          onToggleCn={handleToggleCn}
          onCreditNote={(inv) => { setVatTouched(false); setNoNote(false); setCreditNoteFor(inv); setCreditForm({ ...BLANK_CREDIT_NOTE, invoiceNo: inv.invoice_no || '', invoiceDate: inv.invoice_date || '' }) }}
          supplierIsVat={!!selectedSupplier?.vat_registered}
          onDelete={handleDeleteInvoice}
          hasUnpaid={hasUnpaid}
          aging={aging}
        />
      )}
      {view !== 'list' && selectedSupplier && (
        <SupplierPaymentsList supplierId={selectedSupplier.id} isOwner={(staffRole || 'owner') === 'owner'} showToast={showToast} />
      )}

      {/* ── ADD SUPPLIER MODAL ─────────────────────────────────────────────── */}
      {showAddSupplier && (
        <Modal title="Add Supplier" onClose={() => setShowAddSupplier(false)}>
          {/* THE supplier form — same component as Stock → Suppliers, so both
              screens always ask the same questions */}
          <SupplierForm
            showToast={showToast}
            onSaved={async () => { setShowAddSupplier(false); await fetchSuppliers() }}
            onCancel={() => setShowAddSupplier(false)}
          />
        </Modal>
      )}

      {/* ── SUPPLIER CREDIT NOTE MODAL ──────────────────────────────────────── */}
      {creditNoteFor && (() => {
        const net = Math.round(Number(creditForm.netAmount) || 0)
        const vat = selectedSupplier?.vat_registered && noNote ? 0 : Math.round(Number(creditForm.vatAmount) || 0)
        // A supplier who isn't VAT-registered never charged VAT, so they have
        // none to credit back. Expected rate is zero, and VAT on such a note
        // is a red flag worth stopping to look at.
        const supplierVat = !!selectedSupplier?.vat_registered
        // Confirmed "no credit note" discount from a VAT-registered supplier
        const paperless = supplierVat && noNote
        const expectedRate = supplierVat && !noNote ? vatRate : 0
        const outstanding = (creditNoteFor.amount ?? 0) - (creditNoteFor.amount_paid ?? 0) - (creditNoteFor.credit_total ?? 0)
        const tooBig = net + vat > outstanding + BILL_ROUNDING_RS
        return (
          <Modal title={`${supplierVat && !paperless ? 'Credit note' : 'Discount'} against ${creditNoteFor.invoice_no}`} onClose={() => setCreditNoteFor(null)}>
            {supplierVat && (
              <label className={`flex items-start gap-2 rounded-lg border-2 px-3 py-2 mb-3 cursor-pointer ${noNote ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}>
                <input type="checkbox" checked={noNote} onChange={e => setNoNote(e.target.checked)} className="mt-0.5" />
                <span className="text-xs text-slate-700">
                  <span className="font-bold">No credit note — the supplier has confirmed they won&apos;t issue one</span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    For a discount given with no paperwork, e.g. an early-payment discount. If a credit note is coming, leave this unticked
                    and don&apos;t record anything yet — the balance stays open on the invoice until the note arrives.
                  </span>
                </span>
              </label>
            )}
            <p className="text-xs text-slate-500 mb-3">
              {paperless
                ? `Recorded as a discount with its own DISC number. With no credit note your input VAT stays exactly as invoiced, so nothing changes on the VAT return.`
                : supplierVat
                ? 'Copy the figures straight off the supplier\u2019s note. Don\u2019t work the discount out yourself — your VAT claim has to match their document, because that is what IRD cross-checks.'
                : `${selectedSupplier?.name} is not VAT-registered, so there is no VAT and nothing goes on the VAT return. If they gave you a note, put its number in — otherwise leave it blank and one is issued for your own records.`}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">
                  {paperless ? 'Reference' : supplierVat ? 'Credit note no. *' : 'Their note no. (if any)'}
                </label>
                {paperless
                  ? <p className="px-3 py-2 rounded-lg border-2 border-slate-100 bg-slate-50 text-sm text-slate-500">DISC number issued on save</p>
                  : <input value={creditForm.creditNoteNo} autoFocus
                      onChange={e => setCreditForm(f => ({ ...f, creditNoteNo: e.target.value }))}
                      placeholder={supplierVat ? 'e.g. CRN/046637' : 'leave blank if none'}
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">{supplierVat && !paperless ? 'Credit note date *' : 'Date *'}</label>
                <input type="date" value={creditForm.creditNoteDate}
                  onChange={e => setCreditForm(f => ({ ...f, creditNoteDate: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
                {supplierVat && !paperless && <p className="text-[10px] text-slate-400 mt-1">Exactly as printed on the note. If that month&apos;s VAT is already finalised, the note is counted in the next open month of the same quarter.</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Their invoice no.</label>
                <input value={creditForm.invoiceNo}
                  onChange={e => setCreditForm(f => ({ ...f, invoiceNo: e.target.value }))}
                  placeholder="e.g. CRI/250787/92"
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
                <p className="text-[10px] text-slate-400 mt-1">As printed on the note — Schedule 04 lists this, not our GRN number.</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Their invoice date</label>
                <input type="date" value={creditForm.invoiceDate}
                  onChange={e => setCreditForm(f => ({ ...f, invoiceDate: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">{supplierVat && !paperless ? 'Sub total (excl VAT) *' : 'Discount amount *'}</label>
                <input type="number" step="0.01" value={creditForm.netAmount}
                  onChange={e => {
                    const v = e.target.value
                    setCreditForm(f => ({
                      ...f,
                      netAmount: v,
                      // Fill the usual answer in; the operator overwrites it
                      // whenever the note disagrees.
                      vatAmount: vatTouched ? f.vatAmount
                        : (Number(v) > 0 && expectedRate > 0 ? String(Math.round(Number(v) * expectedRate) / 100) : ''),
                    }))
                  }}
                  placeholder="7575.44"
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
              </div>
              {/* No VAT box for an unregistered supplier — there is nothing to
                  put in it. Say why, and what to do if their note disagrees,
                  rather than showing a field that must stay at zero. */}
              {paperless ? (
                <div className="flex items-end">
                  <p className="text-[11px] text-slate-500 leading-snug">
                    <span className="font-bold">No VAT.</span> Type the full amount taken off the invoice. With no credit note,
                    the VAT you claimed on the invoice stays as it is.
                  </p>
                </div>
              ) : supplierVat ? (
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">VAT on the note</label>
                  <input type="number" step="0.01" value={creditForm.vatAmount}
                    onChange={e => { setVatTouched(true); setCreditForm(f => ({ ...f, vatAmount: e.target.value })) }}
                    placeholder="1363.58"
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Filled in at {vatRate}% — change it to whatever the note actually shows.
                  </p>
                </div>
              ) : (
                <div className="flex items-end">
                  <p className="text-[11px] text-slate-500 leading-snug">
                    <span className="font-bold">No VAT.</span> {selectedSupplier?.name} is not registered, so nothing
                    reaches the VAT return. If their note does show VAT, fix the supplier record first — you may be
                    missing input VAT on their GRNs too.
                  </p>
                </div>
              )}
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-500 mb-1">Reason</label>
                <select value={creditForm.reason}
                  onChange={e => setCreditForm(f => ({ ...f, reason: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400 bg-white">
                  {CREDIT_REASONS.map(r => <option key={r.v} value={r.v}>{r.l}</option>)}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-500 mb-1">Remarks from the note</label>
                <input value={creditForm.remarks}
                  onChange={e => setCreditForm(f => ({ ...f, remarks: e.target.value }))}
                  placeholder="e.g. qty discount of 2.5%"
                  className="w-full px-3 py-2 rounded-lg border-2 border-slate-200 text-sm outline-none focus:border-orange-400" />
              </div>
            </div>

            {(net > 0 || vat > 0) && (
              <div className={`mt-3 rounded-lg px-3 py-2 text-xs border ${tooBig ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200'}`}>
                {/* Supplier notes carry cents; everything here is whole rupees,
                    as are the IRD schedules. Show what will actually be saved. */}
                <p className="font-bold text-slate-700">
                  Recorded as Rs.{net.toLocaleString()} + VAT Rs.{vat.toLocaleString()} = Rs.{(net + vat).toLocaleString()}
                </p>
                {/* A note can legitimately be zero-rated, or cover a mix of
                    rates, or be raised at a rate that has since changed — so
                    an odd percentage is a prompt to look at the paper, never a
                    reason to refuse the entry. */}
                {!tooBig && net > 0 && !supplierVat && vat > 0 && (
                  <p className="text-red-600 font-bold mt-0.5">
                    {selectedSupplier?.name} is not VAT-registered, so they cannot charge VAT — or credit it back.
                    Either the note has no VAT, or the supplier record is wrong.
                  </p>
                )}
                {!tooBig && net > 0 && supplierVat && !paperless && Math.abs(vat - Math.round(net * vatRate / 100)) > 1 && (
                  <p className="text-amber-700 font-bold mt-0.5">
                    That is {(vat / net * 100).toFixed(1)}% of the sub-total, not {vatRate}% — fine if the note is zero-rated,
                    covers a mix of rates, or was raised when the rate was different. Otherwise check the figures.
                  </p>
                )}
                {tooBig
                  ? <p className="text-red-600 font-bold mt-0.5">Only Rs.{outstanding.toLocaleString()} is outstanding on this invoice — check you picked the right one.</p>
                  : <p className="text-slate-500 mt-0.5">
                      Rs.{(net + vat).toLocaleString()} off what you owe · {vat > 0
                        ? `input VAT down Rs.${vat.toLocaleString()} in ${String(creditForm.creditNoteDate).slice(0, 7)}`
                        : 'no VAT to adjust, so nothing goes on Schedule 04'} · Rs.{net.toLocaleString()} to profit.
                      No cash moves.
                    </p>}
              </div>
            )}

            <div className="flex gap-2 mt-4">
              <button onClick={() => setCreditNoteFor(null)}
                className="flex-1 px-4 py-2.5 rounded-xl border-2 border-slate-200 text-sm font-bold text-slate-600">Cancel</button>
              <button onClick={saveCreditNote}
                disabled={creditSaving || (supplierVat && !paperless && !creditForm.creditNoteNo.trim()) || !creditForm.creditNoteDate || net <= 0 || tooBig}
                className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-40 text-white font-black text-sm py-2.5 rounded-xl">
                {creditSaving ? 'Saving…' : supplierVat && !paperless ? 'Record credit note' : 'Record discount'}
              </button>
            </div>
          </Modal>
        )
      })()}

      {/* ── EDIT SUPPLIER MODAL ─────────────────────────────────────────────── */}
      {editingSupplier && (
        <Modal title={`Edit ${editingSupplier.name}`} onClose={() => setEditingSupplier(null)}>
          <SupplierForm
            initial={editingSupplier}
            showToast={showToast}
            onSaved={async () => { setEditingSupplier(null); await fetchSuppliers() }}
            onCancel={() => setEditingSupplier(null)}
          />
        </Modal>
      )}

      {/* ── ADD INVOICE MODAL ──────────────────────────────────────────────── */}
      {showAddInvoice && selectedSupplier && (
        <Modal title={`Add Invoice — ${selectedSupplier.name}`} onClose={() => setShowAddInvoice(false)}>
          <p className="text-[11px] text-slate-400 -mt-2 mb-3">
            New stock arrivals create their invoice automatically when the GRN is posted — use this for
            <strong> old pre-system debts</strong> (enter each as an opening balance) or an invoice with no GRN.
          </p>
          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Supplier Invoice No. <span className="text-red-500">*</span></label>
              <input
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                placeholder="e.g. INV-2026-0042"
                value={newInvoice.invoice_no}
                onChange={e => setNewInvoice(p => ({ ...p, invoice_no: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Invoice Date</label>
                <input
                  type="date"
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  value={newInvoice.invoice_date}
                  onChange={e => handleInvoiceDateChange(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Due Date</label>
                <input
                  type="date"
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                  value={newInvoice.due_date}
                  onChange={e => setNewInvoice(p => ({ ...p, due_date: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Amount (Rs.) <span className="text-red-500">*</span></label>
              <input
                type="number"
                min={1}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                placeholder="0"
                value={newInvoice.amount}
                onChange={e => setNewInvoice(p => ({ ...p, amount: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Notes</label>
              <textarea
                rows={2}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
                placeholder="Optional"
                value={newInvoice.notes}
                onChange={e => setNewInvoice(p => ({ ...p, notes: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-slate-100">
            <button
              onClick={() => setShowAddInvoice(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-500 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleAddInvoice}
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Add Invoice'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── RECORD PAYMENT MODAL ───────────────────────────────────────────── */}
      {/* 8-digit payment confirmation — the operator copies this before the money moves */}
      {paySlip && (
        <div className="fixed inset-0 bg-black/60 z-[80] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full text-center">
            <p className="text-sm font-black text-emerald-600">✓ Payment recorded</p>
            <p className="text-xs text-slate-400 mt-3 font-bold uppercase tracking-widest">Payment Confirmation Number</p>
            <p className="font-mono text-4xl font-black tracking-[0.2em] text-slate-900 my-3">{paySlip.no}</p>
            {paySlip.kind === 'cheque' ? (
              <div className="text-left text-sm text-slate-600 bg-slate-50 rounded-xl p-3.5 leading-relaxed">
                ✍️ Write this number on the <b>cheque book slip</b> for cheque <b>{paySlip.reference || '—'}</b>, with:<br />
                • Supplier: <b>{paySlip.supplier}</b><br />
                • Amount: <b>{formatRs(paySlip.amount)}</b><br />
                • Date: <b>{paySlip.date}</b>
              </div>
            ) : (
              <div className="text-left text-sm text-slate-600 bg-slate-50 rounded-xl p-3.5 leading-relaxed">
                🏦 Type this number into the <b>remarks / reference field</b> of the online bank transfer <b>before sending</b> — the bank statement will then carry it.<br />
                • Supplier: <b>{paySlip.supplier}</b><br />
                • Amount: <b>{formatRs(paySlip.amount)}</b>
              </div>
            )}
            <p className="text-[11px] text-red-600 font-bold mt-3">{paySlip.kind === 'cheque' ? 'The owner signs ONLY cheques whose slip carries a confirmation number.' : 'Transfers without this number in remarks are treated as unauthorised.'}</p>
            <button onClick={() => setPaySlip(null)} className="mt-4 w-full py-3 rounded-xl bg-slate-800 text-white text-sm font-black hover:bg-slate-700">Done — number copied</button>
          </div>
        </div>
      )}

      {showPrepay && selectedSupplier && (
        <Modal title={`Pay in advance — ${selectedSupplier.name}`} onClose={() => setShowPrepay(false)}>
          <p className="text-xs text-slate-500 mb-4">No invoice yet. The money sits on the supplier's account and settles their next invoices automatically — or use <strong>Apply prepaid</strong> on an invoice.{(selectedSupplier.total_owed ?? 0) > 0 && <> This supplier is currently owed {formatRs(selectedSupplier.total_owed)}; that is settled first.</>}</p>
          <div className="flex flex-col gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Amount (Rs.) <span className="text-red-500">*</span></label>
              <input type="number" min={1} className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" value={newPayment.amount} onChange={e => setNewPayment(p => ({ ...p, amount: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Payment Date</label>
                <input type="date" className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" value={newPayment.payment_date} onChange={e => setNewPayment(p => ({ ...p, payment_date: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Method</label>
                <select className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white" value={newPayment.method} onChange={e => setNewPayment(p => ({ ...p, method: e.target.value }))}>
                  <option>Cash</option>
                  <option>Online</option>
                  <option>Cheque</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Reference</label>
              <input className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" placeholder={String(newPayment.method).toLowerCase().includes('cheque') ? 'Cheque number *' : 'Transfer reference'} value={newPayment.reference} onChange={e => setNewPayment(p => ({ ...p, reference: e.target.value }))} />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">What is it for?</label>
              <input className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400" placeholder="e.g. deposit on the October tyre order" value={newPayment.notes} onChange={e => setNewPayment(p => ({ ...p, notes: e.target.value }))} />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-slate-100">
            <button onClick={() => setShowPrepay(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-500 hover:bg-slate-50 transition-colors">Cancel</button>
            <button onClick={handlePrepayment} disabled={saving} className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold transition-colors disabled:opacity-50">{saving ? 'Saving…' : 'Record prepayment'}</button>
          </div>
        </Modal>
      )}

      {showRecordPayment && (
        <Modal title="Record Payment" onClose={() => setShowRecordPayment(null)}>
          {(() => {
            const inv = showRecordPayment
            const alreadyPaid = inv.amount_paid ?? 0
            const credited = inv.credit_total ?? 0
            const balance = supplierBillOwed(inv)
            const payAmt = Math.round(Number(newPayment.amount) || 0)
            const discAmt = Math.round(Number(newPayment.discount) || 0)
            const leftAfter = leftAfterRounding(balance - payAmt - discAmt, payAmt + discAmt > 0)
            return (
              <>
                {/* Invoice summary */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 text-sm">
                  <p className="font-bold text-slate-800 mb-1">{inv.invoice_no}</p>
                  <div className="grid grid-cols-3 gap-2 text-xs text-slate-500">
                    <div>
                      <span className="block font-semibold text-slate-700">Total</span>
                      {formatRs(inv.amount)}
                    </div>
                    <div>
                      <span className="block font-semibold text-slate-700">Paid{credited > 0 ? ' + credited' : ''}</span>
                      {formatRs(alreadyPaid + credited)}
                    </div>
                    <div>
                      <span className="block font-semibold text-orange-600">Balance</span>
                      <span className="font-bold text-orange-600">{formatRs(balance)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Payment Amount (Rs.) <span className="text-red-500">*</span></label>
                    <input
                      type="number"
                      min={0}
                      max={balance}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                      placeholder={String(balance)}
                      value={newPayment.amount}
                      onChange={e => setNewPayment(p => ({ ...p, amount: e.target.value }))}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Payment Date</label>
                      <input
                        type="date"
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                        value={newPayment.payment_date}
                        onChange={e => setNewPayment(p => ({ ...p, payment_date: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">Method</label>
                      <select
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
                        value={newPayment.method}
                        onChange={e => setNewPayment(p => ({ ...p, method: e.target.value }))}
                      >
                        <option>Cash</option>
                        <option>Online</option>
                        <option>Cheque</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Reference</label>
                    <input
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
                      placeholder={String(newPayment.method).toLowerCase().includes('cheque') ? 'Cheque number *' : 'Transfer reference'}
                      value={newPayment.reference}
                      onChange={e => setNewPayment(p => ({ ...p, reference: e.target.value }))}
                    />
                  </div>
                  {/* Early-payment discount with no paperwork. Only when the supplier
                      has said no credit note will come — one still coming is left
                      open and entered when it arrives, so it is never missed. */}
                  <div className={`rounded-lg border-2 px-3 py-2.5 ${discAmt > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200'}`}>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Discount taken (Rs.) — only if NO credit note will come</label>
                    <input
                      type="number" min={0} max={balance}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 bg-white"
                      placeholder="0"
                      value={newPayment.discount}
                      onChange={e => setNewPayment(p => ({ ...p, discount: e.target.value }))}
                    />
                    {discAmt > 0 && (
                      <label className="flex items-start gap-2 mt-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5" checked={newPayment.discountConfirmed}
                          onChange={e => setNewPayment(p => ({ ...p, discountConfirmed: e.target.checked }))} />
                        <span className="text-[11px] text-slate-700">
                          <span className="font-bold">The supplier confirmed no credit note will be issued.</span> If a note is coming, clear this box and enter the note when it arrives.
                        </span>
                      </label>
                    )}
                    <p className="text-[10px] text-slate-400 mt-1.5">
                      Already prepaid? Leave the payment at 0 and enter just the discount to close what&apos;s left.
                    </p>
                  </div>
                  {(payAmt > 0 || discAmt > 0) && leftAfter > 0 && (
                    <div className="rounded-lg border-2 border-slate-200 px-3 py-2">
                      <p className="text-xs font-black text-slate-700 mb-1">Why is {formatRs(leftAfter)} left?</p>
                      {([['later', 'We\u2019ll pay the rest later'], ['credit_note', 'Supplier will send a credit note for it']] as const).map(([v, l]) => (
                        <label key={v} className="flex items-center gap-2 py-0.5 cursor-pointer text-xs text-slate-700">
                          <input type="radio" name="shortReason" checked={newPayment.shortReason === v}
                            onChange={() => setNewPayment(p => ({ ...p, shortReason: v }))} />
                          {l}
                        </label>
                      ))}
                    </div>
                  )}
                  {(payAmt > 0 || discAmt > 0) && (
                    <p className={`text-xs font-bold ${leftAfter < 0 ? 'text-red-600' : leftAfter === 0 ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {payAmt > 0 ? `Pay ${formatRs(payAmt)}` : 'No payment'}{discAmt > 0 ? ` + discount ${formatRs(discAmt)}` : ''} ·{' '}
                      {leftAfter < 0 ? `${formatRs(-leftAfter)} more than the balance` : leftAfter === 0 ? 'invoice fully settled' : `${formatRs(leftAfter)} still owed`}
                    </p>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Notes</label>
                    <textarea
                      rows={2}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400 resize-none"
                      placeholder="Optional"
                      value={newPayment.notes}
                      onChange={e => setNewPayment(p => ({ ...p, notes: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-slate-100">
                  <button
                    onClick={() => setShowRecordPayment(null)}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-semibold text-slate-500 hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleRecordPayment}
                    disabled={saving}
                    className="px-5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold transition-colors disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Record Payment'}
                  </button>
                </div>
              </>
            )
          })()}
        </Modal>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-slate-100">
          <h2 className="text-base font-black text-slate-900">{title}</h2>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 transition-colors text-xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  )
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-16">
      <div className="w-8 h-8 border-4 border-orange-200 border-t-orange-500 rounded-full animate-spin" />
    </div>
  )
}

// ── VIEW 1: Supplier List ─────────────────────────────────────────────────────
function SupplierListView({
  suppliers,
  loading,
  onAddSupplier,
  onSelectSupplier,
  onEditSupplier,
}: {
  suppliers: any[]
  loading: boolean
  onAddSupplier: () => void
  onSelectSupplier: (s: any) => void
  onEditSupplier: (s: any) => void
}) {
  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-black text-slate-900">Suppliers</h1>
        <button
          onClick={onAddSupplier}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold transition-colors shadow-sm"
        >
          <span className="text-base leading-none">+</span>
          Add Supplier
        </button>
      </div>

      {loading ? (
        <Spinner />
      ) : suppliers.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
          <p className="text-slate-400 font-semibold text-sm">No suppliers yet.</p>
          <p className="text-slate-300 text-xs mt-1">Add your first supplier to start tracking payables.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Supplier</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Contact</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Terms</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Total Owed</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Overdue</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Action</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.map((s: any) => (
                  <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800 text-sm">
                        {s.name}
                        {/* The code survives renames — quote it on orders and cheques */}
                        {s.supplier_code && <span className="ml-1.5 text-[10px] font-mono font-bold text-slate-400">{s.supplier_code}</span>}
                      </p>
                      {s.email && (
                        <p className="text-xs text-slate-400 mt-0.5">{s.email}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {s.contact_name && (
                        <p className="text-xs text-slate-600 font-semibold">{s.contact_name}</p>
                      )}
                      {s.phone && (
                        <p className="text-xs text-slate-400 mt-0.5">{s.phone}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs text-slate-500">{s.payment_terms ?? 30} days</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(s.total_owed ?? 0) > 0 ? (
                        <span className="font-bold text-orange-500 text-sm">{formatRs(s.total_owed)}</span>
                      ) : (s.advance_balance ?? 0) > 0 ? null : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                      {(s.advance_balance ?? 0) > 0 && (
                        <span className="block text-[11px] font-bold text-emerald-600" title="Paid ahead of any invoice — settles the next bill automatically">
                          {formatRs(s.advance_balance)} prepaid
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(s.overdue_amount ?? 0) > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="font-bold text-red-600 text-sm">{formatRs(s.overdue_amount)}</span>
                          {(s.overdue_count ?? 0) > 0 && (
                            <span className="inline-block text-[10px] font-black px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">
                              {s.overdue_count}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300 text-sm">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => onEditSupplier(s)}
                        className="px-3 py-1.5 mr-1.5 rounded-lg border border-blue-200 text-xs font-semibold text-blue-600 hover:bg-blue-50 transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => onSelectSupplier(s)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:border-slate-300 transition-colors"
                      >
                        View Invoices
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ── VIEW 2: Invoice List ──────────────────────────────────────────────────────
function InvoiceListView({
  supplier,
  invoices,
  loading,
  showIncludePaid,
  onToggleIncludePaid,
  onBack,
  onAddInvoice,
  onPay,
  onPrepay,
  onApplyAdvance,
  onToggleCn,
  onCreditNote,
  onDelete,
  supplierIsVat,
  hasUnpaid,
  aging,
}: {
  supplier: any
  invoices: any[]
  loading: boolean
  showIncludePaid: boolean
  onToggleIncludePaid: () => void
  onBack: () => void
  onAddInvoice: () => void
  onPay: (inv: any) => void
  onPrepay: () => void
  onApplyAdvance: (inv: any) => void
  onToggleCn: (inv: any, on: boolean) => void
  onCreditNote: (inv: any) => void
  onDelete: (inv: any) => void
  supplierIsVat: boolean
  hasUnpaid: boolean
  aging: { current: number; b30: number; b60: number; b60plus: number }
}) {
  const today = todayStr()

  return (
    <div>
      {/* Header row */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-800 transition-colors"
        >
          <span className="text-base">←</span> Suppliers
        </button>
        <h2 className="text-xl font-black text-slate-900 flex-1">{supplier.name}</h2>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showIncludePaid}
            onChange={onToggleIncludePaid}
            className="rounded accent-orange-500"
          />
          Show paid
        </label>
        <button
          onClick={onPrepay}
          title="Pay this supplier before any invoice — the money sits on their account and settles the next bills"
          className="flex items-center gap-2 px-4 py-2 rounded-xl border-2 border-emerald-400 text-emerald-700 hover:bg-emerald-50 text-sm font-bold transition-colors"
        >
          💵 Pay in advance
        </button>
        <button
          onClick={onAddInvoice}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold transition-colors shadow-sm"
        >
          <span className="text-base leading-none">+</span>
          Add Invoice
        </button>
      </div>

      {/* Supplier summary card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-1">Supplier</p>
          <p className="font-bold text-slate-800">{supplier.name}</p>
          {supplier.contact_name && <p className="text-xs text-slate-500 mt-0.5">{supplier.contact_name}</p>}
          {supplier.phone && <p className="text-xs text-slate-400">{supplier.phone}</p>}
          {supplier.email && <p className="text-xs text-slate-400">{supplier.email}</p>}
        </div>
        {supplier.address && (
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-1">Address</p>
            <p className="text-xs text-slate-500 whitespace-pre-wrap">{supplier.address}</p>
          </div>
        )}
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-1">Payment Terms</p>
          <p className="text-sm text-slate-600">{supplier.payment_terms ?? 30} days</p>
          {(supplier.total_owed ?? 0) > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-0.5">Total Outstanding</p>
              <p className="text-lg font-black text-orange-500">{formatRs(supplier.total_owed)}</p>
            </div>
          )}
          {(supplier.advance_balance ?? 0) > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-0.5">Prepaid on account</p>
              <p className="text-lg font-black text-emerald-600">{formatRs(supplier.advance_balance)}</p>
              <p className="text-[11px] text-slate-400">Paid ahead — settles the next invoice automatically</p>
            </div>
          )}
        </div>
      </div>

      {/* Invoice table */}
      {loading ? (
        <Spinner />
      ) : invoices.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center">
          <p className="text-slate-400 font-semibold text-sm">No invoices{showIncludePaid ? '' : ' (unpaid)'}.</p>
          <p className="text-slate-300 text-xs mt-1">Add a supplier invoice to start tracking payables.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-5">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Invoice No.</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Invoice Date</th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-400 uppercase tracking-wide">Due Date</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Amount</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Paid</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Balance</th>
                  <th className="px-4 py-3 text-center text-xs font-bold text-slate-400 uppercase tracking-wide">Status</th>
                  <th className="px-4 py-3 text-center text-xs font-bold text-slate-400 uppercase tracking-wide">Days</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-400 uppercase tracking-wide">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv: any) => {
                  const amtPaid = inv.amount_paid ?? 0
                  const credited = inv.credit_total ?? 0
                  // Credit notes settle the bill without cash moving — they
                  // come off the balance exactly as a payment does.
                  const balance = supplierBillOwed(inv)
                  const overdueDays = inv.status === 'overdue' ? daysBetween(inv.due_date, today) : 0
                  return (
                    <tr key={inv.id} className="border-t border-slate-100 hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold text-slate-700">{inv.invoice_no}</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{inv.invoice_date}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{inv.due_date}</td>
                      <td className="px-4 py-3 text-right text-sm font-semibold text-slate-700">{formatRs(inv.amount)}</td>
                      <td className="px-4 py-3 text-right text-xs text-slate-400">
                        {amtPaid > 0 ? formatRs(amtPaid) : '—'}
                        {credited > 0 && (
                          <span className="block text-[10px] font-bold text-emerald-600">credit {formatRs(credited)}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-bold text-slate-800">
                        {balance > 0 ? formatRs(balance) : <span className="text-slate-300">—</span>}
                        {balance > 0 && Number(inv.cn_expected_amount || 0) > 0 ? (
                          <span className="block text-[10px] font-bold text-sky-700">
                            credit note expected {formatRs(Math.min(Number(inv.cn_expected_amount), balance))}
                            {' · '}<button onClick={() => onToggleCn(inv, false)} className="underline text-slate-400 font-semibold">not coming</button>
                          </span>
                        ) : balance > 0 && (amtPaid > 0 || credited > 0) && (
                          <button onClick={() => onToggleCn(inv, true)} className="block ml-auto text-[10px] font-semibold text-sky-700 underline">
                            waiting for a credit note?
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">{statusBadge(inv.status)}</td>
                      <td className="px-4 py-3 text-center">
                        {inv.status === 'overdue' && overdueDays > 0 ? (
                          <span className="text-xs font-bold text-red-600">{overdueDays}d</span>
                        ) : (
                          <span className="text-slate-300 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {inv.status !== 'paid' && (supplier.advance_balance ?? 0) > 0 && (
                            <button
                              onClick={() => onApplyAdvance(inv)}
                              title={`Settle from the ${formatRs(supplier.advance_balance)} paid ahead — no cash moves`}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-[11px] font-bold text-white hover:bg-emerald-700 transition-colors"
                            >
                              Apply prepaid
                            </button>
                          )}
                          {inv.status !== 'paid' && (
                            <button
                              onClick={() => onPay(inv)}
                              className="px-2.5 py-1 rounded-lg border border-emerald-300 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 transition-colors"
                            >
                              Pay
                            </button>
                          )}
                          {inv.status !== 'paid' && (
                            <button
                              onClick={() => onCreditNote(inv)}
                              title={supplierIsVat
                                ? 'The supplier sent a credit note — discount, price adjustment or overcharge'
                                : 'Record a discount the supplier gave on this bill'}
                              className="px-2.5 py-1 rounded-lg border border-blue-200 text-[11px] font-bold text-blue-600 hover:bg-blue-50 transition-colors"
                            >
                              {supplierIsVat ? 'Credit Note' : 'Discount'}
                            </button>
                          )}
                          {amtPaid === 0 && credited === 0 && (
                            <button
                              onClick={() => onDelete(inv)}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-[11px] font-bold text-red-500 hover:bg-red-50 transition-colors"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Aging summary */}
      {hasUnpaid && (
        <div className="mb-4">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wide mb-2">Aging Summary</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <AgingCard label="Current" amount={aging.current} color="text-emerald-600" bg="bg-emerald-50 border-emerald-200" />
            <AgingCard label="1–30 days" amount={aging.b30} color="text-amber-600" bg="bg-amber-50 border-amber-200" />
            <AgingCard label="31–60 days" amount={aging.b60} color="text-orange-600" bg="bg-orange-50 border-orange-200" />
            <AgingCard label="60+ days" amount={aging.b60plus} color="text-red-600" bg="bg-red-50 border-red-200" />
          </div>
        </div>
      )}
    </div>
  )
}

function AgingCard({ label, amount, color, bg }: { label: string; amount: number; color: string; bg: string }) {
  return (
    <div className={`rounded-xl border p-4 ${bg}`}>
      <p className={`text-base font-black ${amount > 0 ? color : 'text-slate-300'}`}>
        {amount > 0 ? formatRs(amount) : '—'}
      </p>
      <p className="text-[11px] font-semibold text-slate-400 mt-0.5">{label}</p>
    </div>
  )
}
