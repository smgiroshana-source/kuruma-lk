'use client'
// The parts on a make / car / car + part page: filters, the grid, Show more.
// Drawn on the server with the first parts; the rest are fetched once, when a
// filter or Show more needs them.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { priceLabel } from '@/lib/partLabels'
import type { HubFacets, HubRow } from '@/lib/hubTypes'
import PartCard from './PartCard'
import Pick from './Pick'
import { GRID } from './grid'

const num = (n: number) => n.toLocaleString('en-US')
const PAGE = 60
const NONE = { code: '', side: '', condition: '', sort: '' }
type Choice = typeof NONE
const KEYS = Object.keys(NONE) as (keyof Choice)[]
const SIDE: Record<string, string> = { left: 'Left side', right: 'Right side' }
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

const fits = (r: HubRow, c: Choice, skip = '') =>
  (skip === 'code' || !c.code || !!r.codes?.includes(c.code)) && (skip === 'side' || !c.side || r.side === c.side) && (skip === 'condition' || !c.condition || r.cond === c.condition)

export default function HubList({ first, total, path, facets, noun }: { first: HubRow[]; total: number; path: string; facets: HubFacets; noun: string }) {
  const [rows, setRows] = useState(first)
  const [feed, setFeed] = useState<'idle' | 'loading' | 'done' | 'failed'>(total > first.length ? 'idle' : 'done')
  const [pick, setPick] = useState<Choice>(NONE)
  const [shown, setShown] = useState(PAGE)
  const putBack = useRef<number | null>(null)
  const [arrived, setArrived] = useState(false)
  const filtered = !!(pick.code || pick.side || pick.condition)

  const loadAll = useCallback(async () => {
    setFeed('loading')
    try {
      const r = await fetch(`/api/store/car${path}`)
      if (!r.ok) throw new Error()
      const all = (await r.json()).products as HubRow[], have = new Set(first.map(p => p.id))
      setRows([...first, ...all.filter(p => !have.has(p.id))])
      setFeed('done')
    } catch { setFeed('failed') }
  }, [path, first])
  const needAll = filtered || !!pick.sort || shown > PAGE
  useEffect(() => { if (needAll && feed === 'idle') loadAll() }, [needAll, feed, loadAll])
  const ready = feed === 'done', waiting = needAll && !ready && feed !== 'failed'

  // The choices live in the address, so Back from a part finds them again
  useBeforePaint(() => {
    const u = new URLSearchParams(window.location.search)
    setPick(Object.fromEntries(KEYS.map(k => [k, (u.get(k) || '').slice(0, 40)])) as Choice)
    try {
      const v = JSON.parse(sessionStorage.getItem('kuruma-hub') || 'null')
      const back = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type === 'back_forward'
      if (back && v?.url === window.location.pathname + window.location.search) { setShown(v.shown); putBack.current = v.y }
    } catch {}
    setArrived(true)
  }, [])
  useEffect(() => {
    const hide = () => { try { sessionStorage.setItem('kuruma-hub', JSON.stringify({ url: window.location.pathname + window.location.search, y: window.scrollY, shown })) } catch {} }
    window.addEventListener('pagehide', hide)
    return () => window.removeEventListener('pagehide', hide)
  }, [shown])
  useBeforePaint(() => {
    // Not before the whole list is drawn, or the browser shifts it afterwards
    if (!arrived || putBack.current === null || waiting) return
    window.scrollTo(0, putBack.current); putBack.current = null
  })

  const choose = (c: Partial<Choice>) => {
    const next = { ...pick, ...c }, u = new URL(window.location.href)
    for (const k of KEYS) if (next[k]) u.searchParams.set(k, next[k]); else u.searchParams.delete(k)
    window.history.replaceState(window.history.state, '', u.pathname + u.search)
    setPick(next); setShown(PAGE)
  }

  const list = useMemo(() => {
    const out = rows.filter(r => fits(r, pick))
    if (pick.sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name))
    if (pick.sort === 'low' || pick.sort === 'high') {
      const up = pick.sort === 'low' ? 1 : -1
      out.sort((a, b) => (priceLabel(a) ? 0 : 1) - (priceLabel(b) ? 0 : 1) || up * (Number(a.price || 0) - Number(b.price || 0)))
    }
    return out
  }, [rows, pick])

  // Until the full list is here the menus show the page's own counts
  const options = (key: 'code' | 'side' | 'condition', f: (r: HubRow) => string[]): [string, number][] => {
    if (!ready) return facets[key === 'condition' ? 'cond' : key]
    const m = new Map<string, number>()
    for (const r of rows) if (fits(r, pick, key)) for (const v of f(r)) m.set(v, (m.get(v) || 0) + 1)
    const known = new Set(facets.code.map(c => c[0]))
    return [...m].filter(([v]) => key !== 'code' || known.has(v)).sort((a, b) => b[1] - a[1])
  }
  const priced = ready && rows.filter(r => priceLabel(r)).length > 20
  const grey = 'bg-[#F4F4F5]'
  const n = filtered && ready ? list.length : total

  return (
    <>
      <div role="group" aria-label="Narrow the list" className="mt-2 flex gap-2 overflow-x-auto scrollbar-none -mx-5 px-5 py-1 md:mx-0 md:px-0 md:flex-wrap">
        <Pick className={grey} label="Model code" value={pick.code} onChange={code => choose({ code })} options={options('code', r => r.codes || []).map(([v, c]) => [v, v, c])} />
        <Pick className={grey} label="Side" any="Either side" value={pick.side} onChange={side => choose({ side })} options={options('side', r => r.side ? [r.side] : []).map(([v, c]) => [v, SIDE[v] || v, c])} />
        <Pick className={grey} label="Condition" value={pick.condition} onChange={condition => choose({ condition })} options={options('condition', r => r.cond ? [r.cond] : []).map(([v, c]) => [v, v, c])} />
        <Pick className={grey} label="Sort" any="Newest first" value={pick.sort} onChange={sort => choose({ sort })} always={total > 6} options={[['name', 'Name A to Z'], ...(priced ? [['low', 'Lowest price'], ['high', 'Highest price']] as [string, string][] : [])]} />
        {(filtered || pick.sort) && <button type="button" onClick={() => choose(NONE)} className="shrink-0 h-[42px] px-3 text-[14px] font-semibold underline underline-offset-[3px] cursor-pointer">Clear</button>}
      </div>
      <p role="status" className="mt-3 text-[#565C66]">{waiting && filtered ? 'Looking through all of them…' : `${num(n)} ${n === 1 ? noun.replace(/s$/, '') : noun} in stock`}</p>

      <div className={`mt-3 ${GRID} ${waiting && shown === PAGE ? 'opacity-40' : ''}`}>{list.slice(0, shown).map((p, i) => <PartCard key={p.id} part={p} eager={i < 4} />)}</div>
      {ready && !list.length && <p className="py-12 text-center text-[#565C66]">Nothing matches these choices. <button type="button" onClick={() => choose(NONE)} className="font-semibold text-[#0F1115] underline underline-offset-[3px] cursor-pointer">Clear them</button></p>}
      {feed === 'failed' && <p className="mt-6 bg-[#F4F4F5] rounded-[16px] px-4 py-2 flex items-center justify-between gap-3 max-w-[760px]">The full list didn’t load. <button type="button" onClick={loadAll} className="h-11 px-3 font-semibold underline underline-offset-[3px] cursor-pointer">Try again</button></p>}
      {(ready ? list.length > shown : !filtered && feed !== 'failed' && total > shown) || (waiting && shown > PAGE)
        ? <div className="mt-8 text-center"><button type="button" disabled={waiting} onClick={() => setShown(s => s + PAGE)} className="h-12 px-6 rounded-full bg-[#0F1115] text-white font-semibold cursor-pointer disabled:opacity-60">{waiting ? 'Loading…' : 'Show more'}</button></div> : null}
    </>
  )
}
