// What every list page of the storefront shares: the header, the phone bar,
// the way back up at the bottom, the footer (2026-12-23).
import { safeJsonLd } from '@/lib/security'
import { storeFont } from '@/lib/storeFont'
import type { HubLink } from '@/lib/hubTypes'
import PhoneBar from './PhoneBar'
import { StoreFooter, StoreHeader } from './StoreChrome'
import Icon from './icons'

const num = (n: number) => n.toLocaleString('en-US')
export const H2 = 'text-[21px] md:text-[24px] font-bold tracking-[-0.035em]'
export const PILL = 'shrink-0 inline-flex items-center gap-1.5 h-[44px] px-[17px] rounded-full text-[14px] font-medium'
export const PILL_LINK = `${PILL} border border-[#CFD1D7] hover:bg-[#F4F4F5]`
export const STRIP = 'flex gap-2 overflow-x-auto scrollbar-none -mx-5 px-5 py-1 md:mx-0 md:px-0 md:flex-wrap'

export default function StoreShell({ crumbs, jsonLd, className = '', tap = {}, children }: {
  crumbs: { name: string; href: string }[]; jsonLd: any[]; className?: string
  tap?: Record<`data-tap-${string}`, string>   // marks WhatsApp / Call taps for a shop (ContactTapTracker)
  children: React.ReactNode
}) {
  return (
    <div {...tap} className={`${storeFont.className} min-h-screen bg-white text-[#0F1115] text-[15px] leading-[1.45] tracking-[-0.01em] ${className}`}>
      {jsonLd.map((d, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(d) }} />)}
      <StoreHeader className="hidden md:block" />
      <PhoneBar />
      <main className="max-w-[1240px] mx-auto px-5 md:px-6 pt-5 md:pt-6 pb-12">
        {children}
        <nav aria-label="Breadcrumb" className="mt-10 text-[14px] text-[#565C66]">
          <ol className="flex flex-wrap items-center gap-x-1.5">
            {crumbs.map((c, i) => i < crumbs.length - 1
              ? <li key={c.href} className="flex items-center gap-1.5"><a href={c.href} className="py-2.5 hover:underline underline-offset-[3px]">{c.name}</a><Icon name="next" size={12} /></li>
              : <li key={c.href} aria-current="page" className="py-2.5 text-[#0F1115] font-medium">{c.name}</li>)}
          </ol>
        </nav>
      </main>
      <StoreFooter />
    </div>
  )
}

export function PageTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <h1 className="text-[28px] md:text-[38px] leading-[1.1] font-bold tracking-[-0.04em] [overflow-wrap:anywhere]">{title}
      <span className="block mt-1.5 text-[15px] md:text-[17px] leading-[1.4] font-normal tracking-[-0.01em] text-[#565C66]">{sub}</span></h1>
  )
}

/** A list of links in columns, each with how many are in stock */
export function LinkGrid({ id, title, note, links, className = 'mt-12' }: { id?: string; title: string; note?: string; links: HubLink[]; className?: string }) {
  if (!links.length) return null
  return (
    <section id={id} className={`scroll-mt-20 md:scroll-mt-28 ${className}`}>
      <h2 className={H2}>{title}</h2>
      {note && <p className="mt-1.5 max-w-[66ch] text-[#565C66]">{note}</p>}
      <ul className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-x-6">
        {links.map(l => <li key={l.href}><a href={l.href} className="flex justify-between gap-3 min-h-[46px] py-3 border-b border-[#E3E4E8] font-medium hover:underline underline-offset-[3px]"><span className="min-w-0 [overflow-wrap:anywhere]">{l.label}</span>{l.note || l.count ? <span className="font-normal text-[#565C66] tabular-nums">{l.note || num(l.count!)}</span> : null}</a></li>)}
      </ul>
    </section>
  )
}

export function About({ title, paragraphs }: { title: string; paragraphs: string[] }) {
  return (
    <section>
      <h2 className={H2}>{title}</h2>
      <div className="mt-2.5 space-y-2.5 max-w-[66ch] text-[#33373E]">{paragraphs.map((t, i) => <p key={i}>{t}</p>)}</div>
    </section>
  )
}
