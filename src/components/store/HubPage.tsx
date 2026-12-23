// The layout of the make, car and car + part pages (new look, 2026-12-23).
// Links are links, not filters, so Google can follow them: a make leads to its
// cars, a car to its kinds of part, a tyre brand to its sizes.
import { safeJsonLd } from '@/lib/security'
import { storeFont } from '@/lib/storeFont'
import { HUB_FIRST, hubFacets } from '@/lib/hub'
import type { HubLink, HubRow } from '@/lib/hubTypes'
import HubList from './HubList'
import PhoneBar from './PhoneBar'
import { StoreFooter, StoreHeader } from './StoreChrome'
import Icon from './icons'

const TOP = 14
const num = (n: number) => n.toLocaleString('en-US')

export default function HubPage({ title, sub, path, rows, noun = 'parts', all, here, links = [], linksTitle, moreLabel, about, faqs = [], crumbs, jsonLd }: {
  title: string; sub: string; path: string; rows: HubRow[]; noun?: string
  all?: HubLink; here?: string            // on a car + part page: back to the whole car, and which kind this is
  links?: HubLink[]; linksTitle: string; moreLabel?: string
  about: { title: string; paragraphs: string[] }
  faqs?: { q: string; a: string }[]
  crumbs: { name: string; href: string }[]; jsonLd: any[]
}) {
  const pill = 'shrink-0 inline-flex items-center gap-1.5 h-[44px] px-[17px] rounded-full text-[14px] font-medium'
  const h2 = 'text-[21px] md:text-[24px] font-bold tracking-[-0.035em]'
  return (
    <div className={`${storeFont.className} min-h-screen bg-white text-[#0F1115] text-[15px] leading-[1.45] tracking-[-0.01em]`}>
      {jsonLd.map((d, i) => <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(d) }} />)}
      <StoreHeader className="hidden md:block" />
      <PhoneBar />

      <main className="max-w-[1240px] mx-auto px-5 md:px-6 pt-5 md:pt-6 pb-12">
        <h1 className="text-[28px] md:text-[38px] leading-[1.1] font-bold tracking-[-0.04em] [overflow-wrap:anywhere]">{title}
          <span className="block mt-1.5 text-[15px] md:text-[17px] leading-[1.4] font-normal tracking-[-0.01em] text-[#565C66]">{sub}</span></h1>

        {(links.length > 0 || all) && (
          <nav aria-label={linksTitle} className="mt-4 flex gap-2 overflow-x-auto scrollbar-none -mx-5 px-5 py-1 md:mx-0 md:px-0 md:flex-wrap">
            {all && <a href={all.href} className={`${pill} border border-[#CFD1D7] hover:bg-[#F4F4F5]`}>{all.label}</a>}
            {here && <span aria-current="page" className={`${pill} bg-[#0F1115] text-white`}>{here}</span>}
            {links.slice(0, TOP).map(l => <a key={l.href} href={l.href} className={`${pill} border border-[#CFD1D7] hover:bg-[#F4F4F5]`}>{l.label}{l.count ? <span className="font-normal text-[#565C66]">{num(l.count)}</span> : null}</a>)}
            {links.length > TOP && <a href="#all" className={`${pill} font-semibold underline underline-offset-[3px]`}>{moreLabel || 'See all'}</a>}
          </nav>
        )}

        <HubList key={path} first={rows.slice(0, HUB_FIRST)} total={rows.length} path={path} facets={hubFacets(rows)} noun={noun} />

        {links.length > 0 && (
          <section id="all" className="mt-12 scroll-mt-20">
            <h2 className={h2}>{linksTitle}</h2>
            <ul className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-x-6">
              {links.map(l => <li key={l.href}><a href={l.href} className="flex justify-between gap-3 min-h-[46px] py-3 border-b border-[#E3E4E8] font-medium hover:underline underline-offset-[3px]"><span className="min-w-0 [overflow-wrap:anywhere]">{l.label}</span>{l.count ? <span className="font-normal text-[#565C66] tabular-nums">{num(l.count)}</span> : null}</a></li>)}
            </ul>
          </section>
        )}

        <div className="mt-12 grid md:grid-cols-2 gap-x-12 gap-y-10 items-start">
          <section>
            <h2 className={h2}>{about.title}</h2>
            <div className="mt-2.5 space-y-2.5 max-w-[66ch] text-[#33373E]">{about.paragraphs.map((t, i) => <p key={i}>{t}</p>)}</div>
          </section>
          {faqs.length > 0 && (
            <section>
              <h2 className={h2}>Common questions</h2>
              <div className="mt-1.5">
                {faqs.map(f => (
                  <details key={f.q} className="group border-b border-[#E3E4E8]">
                    <summary className="flex items-center justify-between gap-4 min-h-[52px] py-3 font-semibold cursor-pointer list-none [&::-webkit-details-marker]:hidden">{f.q}<Icon name="down" size={16} className="shrink-0 group-open:rotate-180" /></summary>
                    <p className="pb-4 max-w-[66ch] text-[#33373E]">{f.a}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>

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
