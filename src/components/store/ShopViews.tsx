'use client'
// The Shops and Saved pages of the home screen, and the "ask a shop" box a
// search ends with when the part isn't in stock.
import CardImg from '@/components/CardImg'
import { toWhatsAppNumber } from '@/lib/constants'
import PartCard from './PartCard'
import { unsave } from './SaveButton'
import Icon from './icons'

export type Shop = { id: string; name: string; slug: string; phone?: string | null; whatsapp?: string | null; location?: string | null; parts: number }
const num = (n: number) => n.toLocaleString('en-US')
const town = (s?: string | null) => String(s || '').replace(/,(?=\S)/g, ', ')
export const waLink = (shop: Shop, text: string) => `https://wa.me/${toWhatsAppNumber(shop.whatsapp || shop.phone || '')}?text=${encodeURIComponent(text)}`
export const GRID = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-3 gap-y-5 sm:gap-x-4 lg:gap-x-[18px] lg:gap-y-8'

/** Call + WhatsApp. data-tap-vendor is what the tap counter looks for. */
export function ShopContact({ shop, text, source = 'home', className = '' }: { shop: Shop; text: string; source?: string; className?: string }) {
  return (
    <div data-tap-vendor={shop.id} data-tap-source={source} className={`flex gap-2 ${className}`}>
      {shop.phone && <a href={`tel:${shop.phone}`} aria-label={`Call ${shop.name}`} className="shrink-0 w-12 h-12 rounded-full border border-[#CFD1D7] bg-white grid place-items-center"><Icon name="phone" /></a>}
      <a href={waLink(shop, text)} target="_blank" rel="noopener" className="h-12 px-5 rounded-full bg-[#0B7D42] hover:bg-[#096A38] text-white font-semibold flex items-center justify-center gap-2"><Icon name="chat" />WhatsApp</a>
    </div>
  )
}

export function AskShops({ q, shops }: { q: string; shops: Shop[] }) {
  return (
    <section className="mt-6 bg-white rounded-[22px] p-5 max-w-[760px]">
      <h2 className="text-[18px] font-bold tracking-[-0.03em]">Ask a shop for it</h2>
      <p className="mt-1 text-[#565C66]">They may have one that isn’t listed yet.</p>
      <ul className="mt-2">
        {shops.filter(s => s.parts > 0).map(s => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 border-t border-[#E3E4E8] first:border-0">
            <span className="font-semibold">{s.name}<span className="block text-[13px] font-normal text-[#565C66]">{town(s.location)}</span></span>
            <ShopContact shop={s} text={`Hi, do you have this part? ${q}`} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ShopsView({ shops, parts, onOpen, children }: { shops: Shop[]; parts: any[]; onOpen: (slug: string) => void; children?: React.ReactNode }) {
  return (
    <>
      <h1 className="pt-3.5 text-[28px] md:text-[38px] leading-[1.1] font-bold tracking-[-0.04em]">Shops</h1>
      <div className="mt-4 grid sm:grid-cols-2 gap-4">
        {shops.map(s => {
          // Three photos of different things, not three of one battery
          const seen = new Set<string>(), pics: string[] = []
          for (const p of parts) if (p.vendor_id === s.id && p.images?.[0]?.url && !seen.has(p.category)) { seen.add(p.category); pics.push(p.images[0].url); if (pics.length === 3) break }
          return (
            <section key={s.id} className="bg-white rounded-[24px] overflow-hidden">
              {s.parts > 0 && <div className="grid grid-cols-[2fr_1fr] grid-rows-2 gap-[3px] h-[210px] bg-[#ECEDEF]">
                {pics.map((u, i) => <CardImg key={u} url={u} alt="" className={`w-full h-full min-h-0 object-cover ${i === 0 ? 'row-span-2' : ''}`} />)}
              </div>}
              <div className="px-[18px] pt-4 pb-[18px]">
                <h2 className="text-[20px] font-bold tracking-[-0.035em]">{s.name}</h2>
                <p className="mt-0.5 text-[#565C66]">{town(s.location)}<br />{s.parts > 0 ? `${num(s.parts)} parts in stock` : 'No parts listed yet'}</p>
                <div className="mt-3.5 flex flex-wrap gap-2">
                  {s.parts > 0 && <button type="button" onClick={() => onOpen(s.slug)} className="h-12 px-5 rounded-full bg-[#0F1115] text-white font-semibold cursor-pointer">See their parts</button>}
                  <ShopContact shop={s} text={`Hi ${s.name}, I found you on kuruma.lk.`} />
                </div>
              </div>
            </section>
          )
        })}
      </div>
      {children}
    </>
  )
}

export function SavedView({ ids, parts, ready, shops }: { ids: string[]; parts: any[]; ready: boolean; shops: Shop[] }) {
  const by = new Map(parts.map(p => [p.id, p]))
  const found = [...ids].reverse().map(id => by.get(id)).filter(Boolean)
  const gone = ready ? ids.filter(id => !by.has(id)) : []
  return (
    <>
      <h1 className="pt-3.5 text-[28px] md:text-[38px] leading-[1.1] font-bold tracking-[-0.04em]">Saved</h1>
      <p className="mt-1 text-[#565C66]">Kept on this phone or computer</p>
      {gone.length > 0 && (
        <p className="mt-4 bg-white rounded-[16px] pl-4 pr-2 py-1.5 flex items-center justify-between gap-3 max-w-[760px]">
          <span className="py-1.5">{gone.length === 1 ? 'One part you saved has' : `${gone.length} parts you saved have`} been sold.</span>
          <button type="button" onClick={() => unsave(gone)} className="shrink-0 h-10 px-3 font-semibold underline underline-offset-[3px] cursor-pointer">Remove</button>
        </p>
      )}
      {shops.map(s => {
        const mine = found.filter(p => p.vendor_id === s.id)
        if (!mine.length) return null
        return (
          <section key={s.id} className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3.5">
              <h2 className="text-[19px] font-bold tracking-[-0.035em]">{s.name}</h2>
              <a href={waLink(s, `Hi ${s.name}, are these still available, and what is today’s price?\n${mine.map(p => `- ${p.name}${p.sku ? `, Part ID ${p.sku}` : ''}`).join('\n')}`)} target="_blank" rel="noopener" data-tap-vendor={s.id} data-tap-source="cart"
                className="h-12 px-5 rounded-full bg-[#0B7D42] hover:bg-[#096A38] text-white font-semibold flex items-center gap-2"><Icon name="chat" />{mine.length === 1 ? 'Ask about this part' : `Ask about all ${mine.length}`}</a>
            </div>
            <div className={GRID}>{mine.map(p => <PartCard key={p.id} part={p} />)}</div>
          </section>
        )
      })}
      {!ids.length && <div className="py-16 text-center text-[#565C66]"><p className="text-[19px] font-semibold tracking-[-0.03em] text-[#0F1115]">Nothing saved yet</p><p className="mt-1">Tap the heart on a part to keep it here.</p></div>}
      {ids.length > 0 && !found.length && !ready && <p className="py-16 text-center text-[#565C66]">Getting your saved parts…</p>}
    </>
  )
}
