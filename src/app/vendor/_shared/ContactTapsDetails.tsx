'use client'
// ── Shared by BOTH vendors — keep vendor-neutral ─────────────────────────────
// Full details behind the "Customers who contacted you from kuruma.lk" card
// (owner, 2026-12-07). One call to /api/vendor/contact-taps when it opens —
// the last 365 days — then every period, chart and list is worked out here.
import { useEffect, useMemo, useState } from 'react'

type Tap = {
  at: string; kind: 'whatsapp' | 'call'; source: 'product' | 'shop' | 'home' | 'cart'; p: number
  product: { id: string; name: string; sku: string; slug: string | null; quantity: number | null; live: boolean } | null
}

const TZ = 'Asia/Colombo'
const dayOf = (iso: string | number) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ })
const hourOf = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })) % 24
const todayStr = () => dayOf(Date.now())
const daysBack = (n: number) => dayOf(Date.parse(todayStr() + 'T00:00:00+05:30') - n * 86400000 + 12 * 3600000)
const shortDay = (d: string) => new Date(d + 'T12:00:00+05:30').toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' })
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`

const SOURCE: Record<Tap['source'], string> = { product: 'Part page', shop: 'Shop page', home: 'Home page', cart: 'Saved parts' }
// Counting began on 7 Dec 2026 (supabase-contact-taps.sql).
const COUNTING_FROM = '2026-12-07'

const PERIODS = [
  { key: 'today', label: 'Today', days: 1 },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
  { key: '365', label: '1 year', days: 365 },
] as const
type PeriodKey = typeof PERIODS[number]['key']

// A sold part's storefront page redirects to similar parts (2026-12-09), so a
// sold part opens in the shop's own Products tab instead — photo, SOLD tag,
// details. onOpenProduct is given the part ID to search for.
export default function ContactTapsDetails({ onClose, onOpenProduct }: { onClose: () => void; onOpenProduct?: (sku: string) => void }) {
  const [taps, setTaps] = useState<Tap[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState<PeriodKey>('30')
  const [showAllRecent, setShowAllRecent] = useState(false)

  const fetchTaps = () => fetch('/api/vendor/contact-taps')
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Could not load'); return j })
    .then(j => setTaps(j.taps || []))
    .catch(e => setError(e.message || 'Could not load'))
  const load = () => { setError(null); fetchTaps() }
  useEffect(() => { fetchTaps() }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  const days = PERIODS.find(p => p.key === period)!.days
  const from = days === 1 ? todayStr() : daysBack(days - 1)

  const view = useMemo(() => {
    if (!taps) return null
    const rows = taps.filter(t => dayOf(t.at) >= from)
    const whatsapp = rows.filter(t => t.kind === 'whatsapp').length
    const calls = rows.length - whatsapp
    const people = new Set(rows.map(t => t.p)).size

    // Bars: by hour for Today, by day otherwise (never before counting began).
    const start = from < COUNTING_FROM ? COUNTING_FROM : from
    const bars: { label: string; full: string; n: number }[] = []
    if (days === 1) {
      for (let h = 0; h < 24; h++) bars.push({ label: hourLabel(h), full: hourLabel(h), n: rows.filter(t => hourOf(t.at) === h).length })
    } else {
      for (let d = start; d <= todayStr(); d = dayOf(Date.parse(d + 'T12:00:00+05:30') + 86400000)) {
        bars.push({ label: shortDay(d), full: shortDay(d), n: rows.filter(t => dayOf(t.at) === d).length })
      }
    }

    const hours = Array.from({ length: 24 }, (_, h) => rows.filter(t => hourOf(t.at) === h).length)

    const sources = (Object.keys(SOURCE) as Tap['source'][])
      .map(s => ({ s, n: rows.filter(t => t.source === s).length }))
      .filter(x => x.n > 0).sort((a, b) => b.n - a.n)

    const byPart = new Map<string, { product: NonNullable<Tap['product']>; whatsapp: number; calls: number; people: Set<number>; last: string }>()
    for (const t of rows) {
      if (!t.product) continue
      const e = byPart.get(t.product.id) || { product: t.product, whatsapp: 0, calls: 0, people: new Set<number>(), last: t.at }
      if (t.kind === 'whatsapp') e.whatsapp++; else e.calls++
      e.people.add(t.p)
      if (t.at > e.last) e.last = t.at
      byPart.set(t.product.id, e)
    }
    const parts = [...byPart.values()].sort((a, b) => (b.whatsapp + b.calls) - (a.whatsapp + a.calls) || b.last.localeCompare(a.last))

    return { rows, whatsapp, calls, people, bars, hours, sources, parts }
  }, [taps, from, days])

  return (
    <div className="fixed inset-0 z-[70] bg-slate-50 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Customers who contacted you from kuruma.lk">
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <h2 className="flex-1 min-w-0 text-base font-black text-slate-900 leading-tight">📲 Customers who contacted you from kuruma.lk</h2>
          <button onClick={onClose} aria-label="Close" className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center text-slate-600 bg-slate-100 active:bg-slate-200 text-lg font-bold">✕</button>
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-3 flex gap-1.5 overflow-x-auto">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => { setPeriod(p.key); setShowAllRecent(false) }}
              className={`shrink-0 min-h-10 px-3.5 rounded-full text-sm font-bold border-2 ${period === p.key ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 active:bg-slate-50'}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button onClick={load} className="min-h-10 px-3 rounded-lg bg-white border border-red-200 font-bold">Try again</button>
          </div>
        )}
        {!view && !error && <p className="text-sm text-slate-400 py-10 text-center">Loading…</p>}

        {view && (<>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'People', n: view.people, cls: 'text-slate-900' },
              { label: '💬 WhatsApp', n: view.whatsapp, cls: 'text-emerald-600' },
              { label: '📞 Calls', n: view.calls, cls: 'text-blue-600' },
            ].map(b => (
              <div key={b.label} className="bg-white rounded-xl border border-slate-200 px-3 py-3">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">{b.label}</p>
                <p className={`text-3xl font-black tabular-nums leading-tight mt-0.5 ${b.cls}`}>{b.n}</p>
              </div>
            ))}
          </div>

          <Section title={days === 1 ? 'Taps by hour, today' : 'Taps by day'}>
            <Bars bars={view.bars} />
          </Section>

          {days > 1 && (
            <Section title="What time customers contact you">
              <Bars bars={view.hours.map((n, h) => ({ label: hourLabel(h), full: hourLabel(h), n }))} />
            </Section>
          )}

          <Section title="Where they tapped">
            {view.sources.length === 0 ? <Empty /> : (
              <ul className="divide-y divide-slate-100">
                {view.sources.map(x => (
                  <li key={x.s} className="flex items-center justify-between py-2 text-sm">
                    <span className="text-slate-700">{SOURCE[x.s]}</span>
                    <span className="font-bold text-slate-900 tabular-nums">{x.n}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Parts customers asked about${view.parts.length ? ` (${view.parts.length})` : ''}`}>
            {view.parts.length === 0 ? <Empty /> : (
              <ul className="divide-y divide-slate-100">
                {view.parts.map(e => (
                  <li key={e.product.id} className="py-2.5 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-800 leading-snug">
                        {e.product.sku && <span className="font-mono text-slate-400 mr-1">{e.product.sku}</span>}
                        {e.product.name}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {!e.product.live ? 'Removed' : (e.product.quantity ?? 0) > 0 ? `${e.product.quantity} in stock` : <span className="text-red-600 font-bold">Sold out</span>}
                        {' · '}last {when(e.last)}
                        {e.product.live && (e.product.quantity ?? 0) > 0 && e.product.slug && <> · <a href={`/product/${e.product.slug}`} target="_blank" rel="noopener noreferrer" className="text-blue-600 font-semibold">View page ↗</a></>}
                        {e.product.live && !((e.product.quantity ?? 0) > 0) && e.product.sku && onOpenProduct && <> · <button type="button" onClick={() => { onOpenProduct(e.product!.sku); onClose() }} className="text-blue-600 font-semibold">Open in Products</button></>}
                      </p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-slate-600 tabular-nums leading-5">
                      {e.whatsapp > 0 && <p>💬 {e.whatsapp}</p>}
                      {e.calls > 0 && <p>📞 {e.calls}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Every tap, newest first">
            {view.rows.length === 0 ? <Empty /> : (<>
              <ul className="divide-y divide-slate-100">
                {(showAllRecent ? view.rows : view.rows.slice(0, 50)).map((t, i) => (
                  <li key={i} className="py-2 flex items-baseline gap-3 text-sm">
                    <span className="shrink-0 w-28 text-xs text-slate-500 tabular-nums">{when(t.at)}</span>
                    <span className="shrink-0">{t.kind === 'whatsapp' ? '💬' : '📞'}</span>
                    <span className="flex-1 min-w-0 truncate text-slate-700">
                      {t.product ? <>{t.product.sku && <span className="font-mono text-slate-400 mr-1">{t.product.sku}</span>}{t.product.name}</> : SOURCE[t.source]}
                    </span>
                  </li>
                ))}
              </ul>
              {!showAllRecent && view.rows.length > 50 && (
                <button onClick={() => setShowAllRecent(true)} className="mt-2 w-full min-h-11 rounded-lg border-2 border-slate-200 text-sm font-bold text-slate-600 active:bg-slate-50">
                  Show all {view.rows.length}
                </button>
              )}
            </>)}
          </Section>
        </>)}
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-2">{title}</p>
      {children}
    </div>
  )
}

function Empty() {
  return <p className="text-sm text-slate-400">No taps in this period.</p>
}

function Bars({ bars }: { bars: { label: string; full: string; n: number }[] }) {
  const max = Math.max(1, ...bars.map(b => b.n))
  const step = Math.max(1, Math.ceil(bars.length / 7))
  return (
    <div>
      <div className="flex items-end gap-px h-28" role="img" aria-label={bars.map(b => `${b.full}: ${b.n}`).join(', ')}>
        {bars.map((b, i) => (
          <div key={i} className="flex-1 max-w-12 flex flex-col justify-end h-full items-center" title={`${b.full}: ${b.n}`}>
            {b.n > 0 && bars.length <= 31 && <span className="text-[10px] font-bold text-slate-500 tabular-nums">{b.n}</span>}
            <div className={'w-full rounded-sm ' + (b.n ? 'bg-emerald-500' : 'bg-slate-100')} style={{ height: `${b.n ? Math.max(6, (b.n / max) * 85) : 4}%` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-px mt-1">
        {bars.map((b, i) => (
          <span key={i} className="flex-1 max-w-12 text-center text-[9px] text-slate-400 whitespace-nowrap overflow-visible">{i % step === 0 ? b.label : ''}</span>
        ))}
      </div>
    </div>
  )
}
