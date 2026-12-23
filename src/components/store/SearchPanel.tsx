'use client'
// What shows while someone is searching: their own recent searches and the
// commonest cars first, then the car, kinds of part, sizes and parts that fit
// what they have typed so far.
import CardImg from '@/components/CardImg'
import { suggest, type StoreIndex } from '@/lib/storeSearch'
import { vehicleWord } from '@/lib/partLabels'
import Icon from './icons'

const num = (n: number) => n.toLocaleString('en-US')
const row = 'w-full flex items-center gap-3 min-h-[54px] px-4 py-2 text-left cursor-pointer hover:bg-[#F4F4F5]'
const box = 'mt-2.5 bg-white rounded-[22px] py-1.5 overflow-hidden'

export function RecentSearches({ recent, onSearch, onDrop, onClear }: { recent: string[]; onSearch: (q: string) => void; onDrop: (q: string) => void; onClear: () => void }) {
  if (!recent.length) return null
  return (
    <section aria-label="Recent searches" className="pt-1.5">
      <div className="flex items-center justify-between text-[14px] font-semibold text-[#565C66]">
        <h2>Recent searches</h2>
        <button type="button" onClick={onClear} className="min-h-[40px] pl-4 cursor-pointer">Clear</button>
      </div>
      <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap">
        {recent.map(r => (
          <span key={r} className="shrink-0 flex items-center h-10 rounded-full bg-white text-[14px] font-medium">
            <button type="button" onClick={() => onSearch(r)} className="h-10 pl-4 pr-1 cursor-pointer">{r}</button>
            <button type="button" onClick={() => onDrop(r)} aria-label={`Remove ${r}`} className="w-9 h-10 grid place-items-center cursor-pointer"><Icon name="close" size={13} /></button>
          </span>
        ))}
      </div>
    </section>
  )
}

export default function SearchPanel({ index, ready, q, shops, onSearch, onShop, onPart, recents }: {
  index: StoreIndex<any>; ready: boolean; q: string
  shops: { id: string; name: string; slug: string; location?: string | null; parts: number }[]
  onSearch: (q: string, part?: string) => void; onShop: (slug: string) => void
  onPart: (total: number) => void; recents: React.ReactNode
}) {
  if (!q.trim()) {
    return (
      <div className="max-w-[760px] mx-auto">
        {recents}
        {ready && <>
          <h2 className="mt-5 text-[14px] font-semibold text-[#565C66]">Popular cars</h2>
          <div className={box}>
            {index.cars.slice(0, 6).map(c => (
              <button key={c.make + c.model} type="button" onClick={() => onSearch(c.model)} className={row}>
                <Icon name="car" size={22} /><span className="font-semibold">{c.make} {c.model}</span>
                <span className="ml-auto text-[14px] text-[#565C66] tabular-nums">{num(c.n)}</span>
              </button>
            ))}
          </div>
        </>}
      </div>
    )
  }
  const s = suggest(index, q)
  const shop = shops.filter(v => v.parts > 0 && q.trim().length > 2 && v.name.toLowerCase().includes(q.trim().toLowerCase()))
  const none = !s.car && !s.sizes.length && !s.parts.length && !shop.length
  return (
    <div className="max-w-[760px] mx-auto">
      {s.fixed && !none && <p className="mt-2.5 bg-white rounded-[16px] px-4 py-3">Showing <strong className="font-semibold">{s.fixed}</strong></p>}
      {s.car && (
        <button type="button" onClick={() => onSearch(s.car!.q)} className="mt-2.5 w-full flex items-center gap-3.5 rounded-[22px] bg-[#0F1115] text-white px-[18px] py-4 text-left cursor-pointer">
          <Icon name="car" size={30} />
          <span><strong className="block text-[18px] leading-tight font-bold tracking-[-0.03em]">{s.car.q} parts</strong><span className="text-[14px] text-[#C9CCD3]">{s.car.make}{ready && `, ${num(s.car.n)} in stock`}</span></span>
          <Icon name="next" size={18} className="ml-auto" />
        </button>
      )}
      {(s.sizes.length > 0 || s.kinds.length > 0 || shop.length > 0) && (
        <div className={box}>
          {shop.map(v => <button key={v.id} type="button" onClick={() => onShop(v.slug)} className={row}><Icon name="shop" size={20} /><span className="font-semibold">{v.name}</span><span className="ml-auto text-[14px] text-[#565C66] tabular-nums">{num(v.parts)}</span></button>)}
          {s.sizes.map(z => <button key={z.size} type="button" onClick={() => onSearch(z.size)} className={row}><Icon name="search" size={18} /><span className="font-semibold">{z.size} tyres</span>{ready && <span className="ml-auto text-[14px] text-[#565C66] tabular-nums">{num(z.n)}</span>}</button>)}
          {s.kinds.map(k => <button key={k.label} type="button" onClick={() => onSearch(k.q, k.label)} className={row}><Icon name="search" size={18} /><span className="font-semibold">{k.q} {/[a-z]/.test(k.label.slice(1)) ? k.label.toLowerCase() : k.label}</span>{ready && <span className="ml-auto text-[14px] text-[#565C66] tabular-nums">{num(k.n)}</span>}</button>)}
        </div>
      )}
      {s.parts.length > 0 && <>
        <h2 className="mt-5 text-[14px] font-semibold text-[#565C66]">Parts</h2>
        <div className={box}>
          {s.parts.map(p => (
            <a key={p.id} href={`/product/${p.slug || p.id}`} onClick={() => onPart(s.total)} className={row}>
              <span className="shrink-0 w-12 h-12 rounded-[12px] overflow-hidden bg-[#ECEDEF] grid place-items-center text-[#565C66]">
                {p.images?.[0]?.url ? <CardImg url={p.images[0].url} alt="" className="w-12 h-12 object-cover" /> : <Icon name="photo" size={18} />}
              </span>
              <span className="min-w-0"><span className="block font-semibold leading-[1.3] [overflow-wrap:anywhere]">{p.name}</span>
                <span className="text-[13px] text-[#565C66]">{[p.sku && `Part ID ${p.sku}`, vehicleWord(p.model, p.name)].filter(Boolean).join(', ')}</span></span>
            </a>
          ))}
          {s.total > s.parts.length && ready && <button type="button" onClick={() => onSearch(q)} className={`${row} font-semibold underline underline-offset-[3px]`}>See all {num(s.total)}</button>}
        </div>
      </>}
      {none && <p className="py-14 text-center text-[#565C66]">{ready ? `Nothing in stock for “${q.trim()}” yet. Press Search to see the closest parts.` : 'Looking through all parts…'}</p>}
    </div>
  )
}
