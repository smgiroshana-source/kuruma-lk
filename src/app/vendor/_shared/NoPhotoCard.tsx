'use client'
// ── Shared by BOTH vendors (Sakura + WHEEL MART) — keep vendor-neutral ────────
// "No photo yet" on the dashboard (owner, 2026-12-24): items in stock that
// customers see on kuruma.lk without a photo. Sold-out and hidden items are
// left out; consumables are in, because the storefront shows them. Tapping an
// item opens the Browse & Count photo window (CountPhotoViewer) to add one,
// and the item leaves the list on the quiet refresh. Worked out from the
// products already loaded: no server calls.
import { useEffect, useMemo, useRef, useState } from 'react'
import { isOnHand } from '@/lib/countCoverage'
import CountPhotoViewer from './CountPhotoViewer'
import { useIncremental } from './useIncremental'

const ON_CARD = 5
type Row = { p: any; loc: string }
const where = (p: any) => [p.loc_store, p.loc_floor, p.loc_sub1, p.loc_sub2].filter(Boolean).join(' › ')

export default function NoPhotoCard({ products, onChanged, showToast }: { products: any[]; onChanged: () => void; showToast: (msg: string) => void }) {
  const [open, setOpen] = useState(false)
  const [item, setItem] = useState<any>(null)

  // Along the racks, so staff can walk the list; no location last
  const list = useMemo(() => products
    .filter(p => isOnHand(p) && !(Number(p.image_count) > 0))
    .map(p => ({ p, loc: where(p) }))
    .sort((a, b) => Number(!a.loc) - Number(!b.loc) || a.loc.localeCompare(b.loc, 'en', { numeric: true }) || String(a.p.name).localeCompare(String(b.p.name), 'en', { numeric: true })), [products])
  const row = ({ p, loc }: Row) => (
    <li key={p.id}>
      <button type="button" onClick={() => setItem(p)} className="w-full text-left min-h-12 py-2 flex items-center gap-3 hover:bg-slate-50 active:bg-slate-100">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold text-slate-900 leading-tight">{p.name}</span>
          <span className="block text-xs text-slate-500 mt-0.5"><span className="font-mono">{p.sku}</span> · {loc ? `📍 ${loc}` : 'No location'} · qty {Number(p.quantity) || 0}</span>
        </span>
        <span className="shrink-0 text-xs font-bold text-orange-700">📷 Add</span>
      </button>
    </li>
  )
  const n = list.length

  return (
    <>
      {n > 0 && (
        <section aria-label="Items without a photo" className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
          <h3 className="text-sm font-black text-slate-900">📷 No photo yet: {n.toLocaleString()} item{n === 1 ? '' : 's'} in stock</h3>
          <p className="text-xs text-slate-500 mt-0.5">Customers see these on kuruma.lk without a photo. Tap one to add it.</p>
          <ul className="mt-1.5 divide-y divide-slate-100">{list.slice(0, ON_CARD).map(row)}</ul>
          {n > ON_CARD && (
            <button type="button" onClick={() => setOpen(true)} className="mt-2 w-full min-h-11 rounded-lg border-2 border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 active:bg-slate-100">See all {n.toLocaleString()}</button>
          )}
        </section>
      )}

      {open && <AllItems list={list} row={row} covered={!!item} onClose={() => setOpen(false)} />}

      {/* Outside the card, so it stays open when the last item leaves the list */}
      {item && <CountPhotoViewer product={item} onClose={() => setItem(null)} onChanged={onChanged} showToast={showToast} />}
    </>
  )
}

// Its own component, so the page-by-page loader starts with the list on screen
function AllItems({ list, row, covered, onClose }: { list: Row[]; row: (r: Row) => React.ReactNode; covered: boolean; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const close = useRef(onClose)
  close.current = onClose
  const found = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return words.length ? list.filter(({ p, loc }) => { const t = `${p.sku} ${p.name} ${loc}`.toLowerCase(); return words.every(w => t.includes(w)) }) : list
  }, [list, search])
  const { visible, remaining, sentinelRef } = useIncremental(found, search)

  useEffect(() => {
    if (covered) return   // the photo window handles its own Esc
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [covered])

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Items without a photo" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2 px-4 pt-3 pb-2">
          <h3 className="flex-1 text-base font-black text-slate-900">📷 No photo yet: {list.length.toLocaleString()}</h3>
          <button type="button" onClick={() => onClose()} aria-label="Close" className="w-11 h-11 -mr-1 rounded-xl flex items-center justify-center text-slate-600 bg-slate-100 active:bg-slate-200">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {/* 16px text: a smaller box makes an iPhone zoom in */}
        <div className="px-4 pb-2"><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Part ID, name or location" aria-label="Search items without a photo"
          className="w-full h-11 px-3 rounded-lg border border-slate-300 text-base text-slate-900" /></div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {found.length ? <ul className="divide-y divide-slate-100">{visible.map(row)}</ul>
            : <p className="py-10 text-center text-sm text-slate-500">{list.length ? 'Nothing here matches that search.' : 'Every item in stock has a photo.'}</p>}
          {remaining > 0 && <div ref={sentinelRef} className="py-4 text-center text-xs text-slate-400">{remaining} more</div>}
        </div>
      </div>
    </div>
  )
}
