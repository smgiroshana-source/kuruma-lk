'use client'
// The home page (new look, 2026-12-23): newest parts, search, saved, shops.
// Drawn on the server with the newest parts; the whole parts list is fetched
// once, when something needs more than those.
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/components/AuthProvider'
import PartCard from '@/components/store/PartCard'
import Icon, { type IconName } from '@/components/store/icons'
import { Logo, StoreFooter } from '@/components/store/StoreChrome'
import { useSavedIds } from '@/components/store/SaveButton'
import SearchPanel, { RecentSearches } from '@/components/store/SearchPanel'
import { AskShops, GRID, SavedView, ShopContact, ShopsView, type Shop } from '@/components/store/ShopViews'
import { conditionLabel, manyOf, priceLabel } from '@/lib/partLabels'
import { buildIndex, mix, say, searchParts, type Doc, type StoreIndex } from '@/lib/storeSearch'
import { HOME, navUrl, readNav, type StoreNav } from '@/lib/storeNav'
import { storeFont } from '@/lib/storeFont'

const num = (n: number) => n.toLocaleString('en-US')
const PAGE = 30
/** Kinds of part offered on the front page: what sells and gets searched most */
const KINDS = ['Headlight', 'Tail Light', 'Side Mirror', 'Door', 'Front Bumper', 'Hybrid Battery', 'Tyres and tubes']
const MAKES = ['Toyota', 'Honda', 'Suzuki', 'Nissan', 'Mitsubishi', 'Daihatsu', 'Mazda']
const RECENT = 'kuruma_recent'
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

type Row = any
const makeOf = (d: Doc<Row>) => String(d.p.make || '').trim().toUpperCase()

/** What is left after every filter but one, so each menu counts its own choices */
function narrow(docs: Doc<Row>[], n: StoreNav, shopId: string, skip = ''): Doc<Row>[] {
  return docs.filter(d => (skip === 'part' || !n.part || d.label === n.part) && (skip === 'cond' || !n.cond || conditionLabel(d.p.condition) === n.cond)
    && (skip === 'make' || !n.make || makeOf(d) === n.make.toUpperCase()) && (skip === 'shop' || !shopId || d.p.vendor_id === shopId))
}
const tally = (docs: Doc<Row>[], f: (d: Doc<Row>) => string) => {
  const m = new Map<string, number>()
  for (const d of docs) { const k = f(d); if (k) m.set(k, (m.get(k) || 0) + 1) }
  return [...m].sort((a, b) => b[1] - a[1])
}
const niceMake = (m: string) => m.length <= 3 ? m : m.split(' ').map(w => w[0] + w.slice(1).toLowerCase()).join(' ')

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string, number?][]; onChange: (v: string) => void }) {
  if (options.length < 2 && !value) return null
  return (
    <span className={`relative shrink-0 inline-flex items-center h-[42px] rounded-full text-[14px] font-medium focus-within:ring-2 focus-within:ring-[#0F1115] ${value ? 'bg-[#0F1115] text-white' : 'bg-white'}`}>
      <span className="pl-4 pr-9 whitespace-nowrap" aria-hidden="true">{value ? options.find(o => o[0] === value)?.[1] || value : label}</span>
      <Icon name="down" size={15} className="absolute right-3.5 pointer-events-none" />
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-[16px] text-[#0F1115]">
        <option value="">{label === 'Sort' ? 'Best match' : `Any ${label.toLowerCase()}`}</option>
        {options.map(([v, l, n]) => <option key={v} value={v}>{n ? `${l} (${num(n)})` : l}</option>)}
      </select>
    </span>
  )
}

export default function HomePage({ initialProducts, shops, synonyms }: { initialProducts: Row[]; shops: Shop[]; synonyms: string[][] }) {
  const { user, role, isAdmin, signOut } = useAuth()
  const [parts, setParts] = useState<Row[]>(initialProducts)
  const [feed, setFeed] = useState<'idle' | 'loading' | 'done' | 'failed'>('idle')
  const [nav, setNav] = useState<StoreNav>(HOME)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [recent, setRecent] = useState<string[]>([])
  const saved = useSavedIds()
  const box = useRef<HTMLInputElement>(null)
  const more = useRef<HTMLDivElement>(null)
  const typed = useDeferredValue(text)

  const total = shops.reduce((s, v) => s + v.parts, 0)
  const shop = shops.find(s => s.slug === nav.shop), shopId = shop?.id || ''
  const results = !nav.view && !!(nav.q || shop)
  const filtered = !!(nav.part || nav.cond || nav.make || nav.sort)

  // ── The whole parts list, once ──
  const loadAll = useCallback(async () => {
    setFeed('loading')
    try {
      const r = await fetch('/api/store')
      if (!r.ok) throw new Error()
      const all = (await r.json()).products as Row[]
      // The page's own rows are the fresher copy (every product edit rebuilds
      // the page; the feed sits in the edge cache). Keep them, and take only
      // older parts from the feed: a newer one the page lacks was sold since.
      const oldest = initialProducts.at(-1)?.created_at, have = new Set(initialProducts.map(p => p.id))
      setParts(oldest ? [...initialProducts, ...all.filter(p => !have.has(p.id) && p.created_at < oldest)] : all)
      setFeed('done')
    } catch { setFeed('failed') }
  }, [initialProducts])
  const needAll = typing || results || filtered || !!nav.view || shown > initialProducts.length - 2 * PAGE
  useEffect(() => { if (needAll && feed === 'idle') loadAll() }, [needAll, feed, loadAll])
  const ready = feed === 'done'

  // Indexing 6,500 parts is only worth it once something is searched or filtered
  const cache = useRef<{ parts: Row[]; ix: StoreIndex<Row> } | null>(null)
  const index = useMemo(() => {
    if (!needAll) return null
    if (cache.current?.parts !== parts) cache.current = { parts, ix: buildIndex<Row>(parts, synonyms) }
    return cache.current!.ix
  }, [needAll, parts, synonyms])

  // ── The address ──
  const places = useRef(new Map<string, { y: number; shown: number }>())
  const here = useRef('/')
  const pushedTyping = useRef(false), putBack = useRef<number | null>(null)
  const leave = () => places.current.set(here.current, { y: window.scrollY, shown })
  const go = useCallback((next: StoreNav, how: 'push' | 'replace' = 'push') => {
    const url = navUrl(next)
    window.history[how === 'replace' || pushedTyping.current ? 'replaceState' : 'pushState'](null, '', url)
    pushedTyping.current = false
    here.current = url
    setNav(next); setTyping(false); setText(next.q); setShown(PAGE)
    box.current?.blur()
    if (how === 'push') window.scrollTo(0, 0)
  }, [])
  const arrive = useCallback((place?: { y: number; shown: number }) => {
    const n = readNav(window.location.search)
    here.current = navUrl(n)
    pushedTyping.current = false
    setNav(n); setText(n.q); setTyping(false); setShown(place?.shown || PAGE)
    if (place) putBack.current = place.y
  }, [])

  useBeforePaint(() => {
    // Back from a part page: the same list, at the same place
    let place
    try {
      const v = JSON.parse(sessionStorage.getItem('kuruma-place') || 'null')
      const back = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type === 'back_forward'
      if (back && v?.url === window.location.pathname + window.location.search) place = v
    } catch {}
    arrive(place)
    document.getElementById('kuruma-wait')?.remove()
    try { const r = JSON.parse(localStorage.getItem(RECENT) || '[]'); if (Array.isArray(r)) setRecent(r) } catch {}
  }, [arrive])
  useEffect(() => {
    const pop = () => { const n = navUrl(readNav(window.location.search)); arrive(places.current.get(n) || { y: 0, shown: PAGE }) }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [arrive])
  useEffect(() => {
    const hide = () => { try { sessionStorage.setItem('kuruma-place', JSON.stringify({ url: window.location.pathname + window.location.search, y: window.scrollY, shown })) } catch {} }
    window.addEventListener('pagehide', hide)
    return () => window.removeEventListener('pagehide', hide)
  }, [shown])

  // ── What to show ──
  const found = useMemo(() => (index && nav.q ? searchParts(index, nav.q) : null), [index, nav.q])
  const feedMix = useMemo(() => mix(parts), [parts])
  const list = useMemo((): Row[] => {
    if (!index || !(nav.q || shopId || filtered)) return feedMix
    const docs = narrow(found ? found.docs : index.docs, nav, shopId)
    const rows = docs.map(d => d.p)
    if (nav.sort === 'newest') return rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    if (nav.sort === 'name') return rows.sort((a, b) => a.name.localeCompare(b.name))
    if (nav.sort === 'low' || nav.sort === 'high') {
      const price = (p: Row) => (priceLabel(p) ? Number(p.price) : NaN), up = nav.sort === 'low' ? 1 : -1
      return rows.sort((a, b) => (isNaN(price(a)) ? 1 : 0) - (isNaN(price(b)) ? 1 : 0) || up * (price(a) - price(b)) || 0)
    }
    // A car on its own is a browse: mix the kinds. A named part keeps best first.
    return found?.hasType ? rows : mix(rows)
  }, [index, found, nav, shopId, filtered, feedMix])

  useBeforePaint(() => {
    if (putBack.current === null || (needAll && !ready && feed !== 'failed')) return
    window.scrollTo(0, putBack.current); putBack.current = null
  })

  // Six pages load by themselves; after that a button, so the footer can be reached
  const auto = shown < PAGE * 6 && list.length > shown
  useEffect(() => {
    if (!auto || !more.current || typing || nav.view) return
    const o = new IntersectionObserver(e => { if (e[0].isIntersecting) setShown(s => s + PAGE) }, { rootMargin: '600px' })
    o.observe(more.current)
    return () => o.disconnect()
  }, [auto, shown, typing, nav.view])

  // ── Searching ──
  const keepRecent = (r: string[]) => { setRecent(r); try { localStorage.setItem(RECENT, JSON.stringify(r)) } catch {} }
  const remember = (q: string) => { if (q.trim().length > 2) keepRecent([q.trim(), ...recent.filter(r => r.toLowerCase() !== q.trim().toLowerCase())].slice(0, 6)) }
  const startTyping = () => {
    // The ref too: Clear focuses the box and asks again in the same tap
    if (typing || pushedTyping.current) return
    leave()
    if (nav.view) setText('')
    // One step in the history, so the phone's Back button closes the search
    window.history.pushState(null, '', window.location.pathname + window.location.search)
    pushedTyping.current = true
    setTyping(true); window.scrollTo(0, 0)
  }
  const search = (q: string, part = '') => {
    if (!q.trim()) return
    if (!typing) leave()
    remember(part ? `${q} ${/[a-z]/.test(part.slice(1)) ? part.toLowerCase() : part}` : q)
    go({ ...HOME, q: q.trim(), part, shop: nav.shop && results ? nav.shop : '' })
  }
  const visit = (next: StoreNav) => { if (!typing) leave(); go(next) }
  const filter = (f: Partial<StoreNav>) => go({ ...nav, ...f }, 'replace')

  // Log a search once, with what it truly found: "What to order" counts the
  // ones that found nothing. Sent only for a finished search, not each letter.
  const logged = useRef('')
  const log = useCallback((query: string, resultCount: number) => {
    // Only the real site: previews and local copies share the live database
    if (logged.current === query || !/(^|\.)kuruma\.lk$/.test(window.location.hostname)) return
    logged.current = query
    fetch('/api/analytics/search', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, category: 'All', conditionFilter: 'All', makeFilter: 'All', resultCount }) }).catch(() => {})
  }, [])
  useEffect(() => { if (ready && found && nav.q) log(nav.q, found.exact ? found.docs.length : 0) }, [ready, found, nav.q, log])

  const h1 = 'text-[28px] md:text-[38px] leading-[1.1] font-bold tracking-[-0.04em]'
  const strip = 'flex gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 py-1 md:mx-0 md:px-0 md:flex-wrap'
  const grid = (rows: Row[], eager = 0) => <div className={`mt-3.5 ${GRID}`}>{rows.map((p, i) => <PartCard key={p.id} part={p} eager={i < eager} />)}</div>
  const waiting = (results || filtered) && !ready && feed !== 'failed'
  const owner = !!user && (role === 'vendor' || isAdmin)
  const shopLink = owner ? { href: isAdmin ? '/admin' : '/vendor', label: isAdmin ? 'Admin' : 'My shop' } : { href: '/login', label: 'Shop login' }
  const tabs: [IconName, string, boolean, () => void][] = [
    ['home', 'Home', !typing && !nav.view && !results, () => { if (typing || nav.view || results || filtered) visit(HOME); else window.scrollTo({ top: 0, behavior: 'smooth' }) }],
    ['search', 'Search', typing || results, () => { startTyping(); box.current?.focus() }],
    ['heart', 'Saved', !typing && nav.view === 'saved', () => visit({ ...HOME, view: 'saved' })],
    ['shop', 'Shops', !typing && nav.view === 'shops', () => visit({ ...HOME, view: 'shops' })],
  ]

  const filters = index && (() => {
    const base = found ? found.docs : index.docs
    const priced = list.filter(p => priceLabel(p)).length > 20
    return (
      <div role="group" aria-label="Narrow the results" className={`mt-3 ${strip}`}>
        <Pick label="Part" value={nav.part} onChange={part => filter({ part })} options={tally(narrow(base, nav, shopId, 'part'), d => d.label).map(([l, n]) => [l, l, n])} />
        <Pick label="Make" value={nav.make} onChange={make => filter({ make })} options={tally(narrow(base, nav, shopId, 'make'), makeOf).map(([m, n]) => [m, niceMake(m), n])} />
        <Pick label="Condition" value={nav.cond} onChange={cond => filter({ cond })} options={tally(narrow(base, nav, shopId, 'cond'), d => conditionLabel(d.p.condition)).map(([c, n]) => [c, c, n])} />
        {nav.q && <Pick label="Shop" value={nav.shop} onChange={s => filter({ shop: s })} options={tally(narrow(base, nav, shopId, 'shop'), d => shops.find(s => s.id === d.p.vendor_id)?.slug || '').map(([s, n]) => [s, shops.find(x => x.slug === s)!.name, n])} />}
        <Pick label="Sort" value={nav.sort} onChange={sort => filter({ sort })} options={[['newest', 'Newest first'], ['name', 'Name A to Z'], ...(priced ? [['low', 'Lowest price'], ['high', 'Highest price']] as [string, string][] : [])]} />
        {filtered && <button type="button" onClick={() => filter({ part: '', cond: '', make: '', sort: '' })} className="shrink-0 h-[42px] px-3 text-[14px] font-semibold underline underline-offset-[3px] cursor-pointer">Clear</button>}
      </div>
    )
  })()

  const recents = <RecentSearches recent={recent} onSearch={q => search(q)} onDrop={q => keepRecent(recent.filter(r => r !== q))} onClear={() => keepRecent([])} />
  // "wagonr mh55s" → "Wagon R MH55S"
  const title = nav.q ? (found?.words.length ? say(found.words).replace(/(^|\s)[a-z]/g, c => c.toUpperCase()) : nav.q) : shop?.name || ''

  return (
    <div className={`${storeFont.className} min-h-screen bg-[#F4F4F5] text-[#0F1115] text-[15px] leading-[1.45] tracking-[-0.01em]`}>
      {/* A link straight to a search: don't flash the front page while it loads */}
      <script dangerouslySetInnerHTML={{ __html: `if(/[?&](search|shop|saved|tab|part)=/.test(location.search)){var s=document.createElement('style');s.id='kuruma-wait';s.textContent='#kuruma-main{visibility:hidden}';document.head.appendChild(s);setTimeout(function(){s.remove()},4000)}` }} />

      <header className={`sticky z-30 bg-[#F4F4F5] ${typing ? 'top-0' : 'top-[-48px] md:top-0'}`}>
        <div className="max-w-[1240px] mx-auto px-4 md:px-6 pt-2.5 pb-2.5 md:py-4 md:grid md:grid-cols-[auto_minmax(0,640px)_auto] md:items-center md:justify-between md:gap-6">
          <div className={`${typing ? 'hidden md:block' : 'flex'} h-[38px] items-center justify-between`}>
            <a href="/" onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); tabs[0][3]() }} aria-label="kuruma.lk home"><Logo plain className="text-[23px] md:text-[27px]" /></a>
            <a href={shopLink.href} className="md:hidden py-2 pl-3 text-[14px] font-semibold text-[#565C66]">{shopLink.label}</a>
          </div>
          <form role="search" action="/" onSubmit={e => { e.preventDefault(); search(text) }} className="mt-1.5 md:mt-0 flex items-center h-[52px] rounded-[26px] bg-white shadow-[0_6px_20px_rgba(15,17,21,.06)] pr-1.5 focus-within:ring-2 focus-within:ring-[#0F1115]">
            {typing
              ? <button type="button" onClick={() => window.history.back()} aria-label="Close search" className="shrink-0 w-12 h-[52px] grid place-items-center cursor-pointer"><Icon name="back" /></button>
              : <Icon name="search" className="ml-[18px]" />}
            <input ref={box} name="search" type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={100}
              placeholder="Search parts, cars or tyre sizes" aria-label="Search parts, cars or tyre sizes" value={text} onFocus={startTyping} onChange={e => { setText(e.target.value); if (!typing) startTyping() }}
              onKeyDown={e => { if (e.key === 'Escape' && typing) window.history.back() }}
              className={`flex-1 min-w-0 h-full bg-transparent outline-none text-[16px] placeholder:text-[#565C66] ${typing ? '' : 'pl-2.5'}`} />
            {text && <button type="button" onClick={() => { setText(''); box.current?.focus(); startTyping() }} aria-label="Clear search" className="shrink-0 w-11 h-[52px] grid place-items-center cursor-pointer"><Icon name="close" size={16} /></button>}
            {typing && text.trim() && <button className="h-10 px-4 rounded-full bg-[#0F1115] text-white text-[14px] font-semibold cursor-pointer">Search</button>}
          </form>
          <nav aria-label="Pages" className="hidden md:flex font-semibold">
            {tabs.slice(2).map(([, label, on, act]) => <button key={label} type="button" onClick={act} aria-current={on ? 'page' : undefined} className="px-3.5 py-3 rounded-full hover:bg-white aria-[current]:bg-white cursor-pointer">{label}</button>)}
            <a href={shopLink.href} className="px-3.5 py-3 rounded-full hover:bg-white">{shopLink.label}</a>
          </nav>
        </div>
      </header>

      <main id="kuruma-main" className="max-w-[1240px] mx-auto px-4 md:px-6 pb-12 min-h-[70vh]">
        {typing ? (index && <SearchPanel index={index} ready={ready} q={typed} shops={shops} recents={recents} onSearch={search} onShop={slug => visit({ ...HOME, shop: slug })} onPart={n => { remember(text); log(text.trim(), n) }} />)
          : nav.view === 'saved' ? <SavedView ids={saved} parts={parts} ready={ready} shops={shops} />
          : nav.view === 'shops' ? (
            <ShopsView shops={shops} parts={parts} onOpen={slug => visit({ ...HOME, shop: slug })}>
              <section className="mt-4 bg-white rounded-[24px] px-[18px] py-5 flex flex-wrap items-center justify-between gap-4">
                <div><h2 className="text-[20px] font-bold tracking-[-0.035em]">Have a parts shop?</h2><p className="mt-0.5 text-[#565C66]">List your stock on kuruma.lk.</p></div>
                <div className="flex gap-2 font-semibold">
                  {!owner && <a href="/register" className="h-12 px-5 rounded-full bg-[#0F1115] text-white grid place-items-center">Start selling</a>}
                  <a href={shopLink.href} className="h-12 px-5 rounded-full border border-[#CFD1D7] grid place-items-center">{shopLink.label}</a>
                  {user && <button type="button" onClick={() => signOut()} className="h-12 px-3 underline underline-offset-[3px] cursor-pointer">Log out</button>}
                </div>
              </section>
            </ShopsView>)
          : <>
            {results ? <>
              {found?.fixed && found.docs.length > 0 && <p className="mt-2 bg-white rounded-[16px] px-4 py-3 max-w-[760px]">Nothing is called “{nav.q}”, so these are for <strong className="font-semibold">{found.fixed}</strong>.</p>}
              <h1 className={`pt-3.5 first-letter:uppercase [overflow-wrap:anywhere] ${h1}`}>{title}{nav.part && nav.q ? ` ${manyOf(nav.part)}` : ''}</h1>
              <p className="mt-1 text-[#565C66]" role="status">
                {waiting ? 'Looking through all parts…' : found && !found.exact ? (found.docs.length ? 'We don’t have that exact part in stock. These are the closest.' : 'Nothing like that is in stock right now.') : `${num(list.length)} ${list.length === 1 ? 'part' : 'parts'} in stock${nav.q && shop ? ` at ${shop.name}` : ''}`}
              </p>
              {shop && !nav.q && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2"><ShopContact shop={shop} text={`Hi ${shop.name}, I found you on kuruma.lk.`} /><a href={`/shop/${shop.slug}`} className="py-3 font-semibold underline underline-offset-[3px]">Address and map</a></div>}
              {!waiting && (found ? found.docs.length > 0 : true) && filters}
            </> : <>
              {recents}
              <h2 className={`pt-3.5 ${h1}`}>{nav.part ? manyOf(nav.part).replace(/^./, c => c.toUpperCase()) : 'Just in'}</h2>
              <h1 className="mt-1 text-[#565C66]">{filtered && ready ? `${num(list.length)} in stock` : `${num(total)} parts and tyres in stock across Sri Lanka`}</h1>
              <div role="group" aria-label="Kind of part" className={`mt-2.5 ${strip}`}>
                {['', ...KINDS].map(k => <button key={k} type="button" aria-pressed={nav.part === k} onClick={() => filter({ part: k, cond: '', make: '', sort: '' })} className="shrink-0 h-[42px] px-[17px] rounded-full bg-white text-[14px] font-medium aria-pressed:bg-[#0F1115] aria-pressed:text-white cursor-pointer">{k ? manyOf(k).replace(/^./, c => c.toUpperCase()) : 'All'}</button>)}
              </div>
              {filtered && !waiting && filters}
            </>}

            {waiting && !list.length ? <div className={`mt-3.5 ${GRID}`} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <div key={i}><div className="aspect-square rounded-[18px] bg-[#E3E4E8] motion-safe:animate-pulse" /><div className="mt-2.5 h-4 rounded bg-[#E3E4E8]" /></div>)}</div>
              : list.length ? grid(list.slice(0, shown), 4)
              : (found ? found.docs.length > 0 : true) && <p className="py-14 text-center text-[#565C66]">No parts match these choices. <button type="button" onClick={() => filter({ part: '', cond: '', make: '', sort: '' })} className="font-semibold text-[#0F1115] underline underline-offset-[3px] cursor-pointer">Clear them</button></p>}
            {feed === 'failed' && <p className="mt-6 bg-white rounded-[16px] px-4 py-2 flex items-center justify-between gap-3 max-w-[760px]">Only the newest parts could be loaded. <button type="button" onClick={loadAll} className="h-10 px-3 font-semibold underline underline-offset-[3px] cursor-pointer">Try again</button></p>}
            <div ref={more} />
            {list.length > shown && !auto && <div className="mt-8 text-center"><button type="button" onClick={() => setShown(s => s + PAGE * 2)} className="h-12 px-6 rounded-full bg-[#0F1115] text-white font-semibold cursor-pointer">Show more</button></div>}
            {ready && found && !found.exact && nav.q && <AskShops q={nav.q} shops={shops} />}
          </>}
      </main>

      <StoreFooter className="border-t border-[#E3E4E8]" makes={MAKES} />
      <div className="h-[72px] md:hidden" />
      <nav aria-label="Main" className="md:hidden fixed z-30 inset-x-0 bottom-0 grid grid-cols-4 bg-white border-t border-[#E3E4E8] pt-1 pb-[max(8px,env(safe-area-inset-bottom))]">
        {tabs.map(([icon, label, on, act]) => (
          <button key={label} type="button" onClick={act} aria-current={on ? 'page' : undefined} className={`grid justify-items-center content-center gap-[3px] min-h-[54px] text-[13px] cursor-pointer ${on ? 'font-semibold' : 'font-medium text-[#565C66]'}`}>
            <Icon name={icon} size={23} />{label}
          </button>
        ))}
      </nav>
    </div>
  )
}
