// The make, car, car + part and tyre size pages (new look, 2026-12-23).
// Links are links, not filters, so Google can follow them: a make leads to its
// cars, a car to its kinds of part, a tyre brand to its sizes.
import { HUB_FIRST, hubFacets } from '@/lib/hub'
import type { HubLink, HubRow } from '@/lib/hubTypes'
import HubList from './HubList'
import StoreShell, { About, H2, LinkGrid, PageTitle, PILL, PILL_LINK, STRIP } from './StoreShell'
import Icon from './icons'

const TOP = 14
const num = (n: number) => n.toLocaleString('en-US')

export default function HubPage({ title, sub, path, rows, noun = 'parts', all, here, links = [], linksTitle, moreLabel, about, faqs = [], crumbs, jsonLd, children }: {
  title: string; sub: string; path: string; rows: HubRow[]; noun?: string
  all?: HubLink; here?: string            // on a car + part page: back to the whole car, and which kind this is
  links?: HubLink[]; linksTitle: string; moreLabel?: string
  about: { title: string; paragraphs: string[] }
  faqs?: { q: string; a: string }[]
  crumbs: { name: string; href: string }[]; jsonLd: any[]
  children?: React.ReactNode              // more about this one page, after the list
}) {
  return (
    <StoreShell crumbs={crumbs} jsonLd={jsonLd}>
      <PageTitle title={title} sub={sub} />

      {(links.length > 0 || all) && (
        <nav aria-label={linksTitle} className={`mt-4 ${STRIP}`}>
          {all && <a href={all.href} className={PILL_LINK}>{all.label}</a>}
          {here && <span aria-current="page" className={`${PILL} bg-[#0F1115] text-white`}>{here}</span>}
          {links.slice(0, TOP).map(l => <a key={l.href} href={l.href} className={PILL_LINK}>{l.label}{l.count ? <span className="font-normal text-[#565C66]">{num(l.count)}</span> : null}</a>)}
          {links.length > TOP && <a href="#all" className={`${PILL} font-semibold underline underline-offset-[3px]`}>{moreLabel || 'See all'}</a>}
        </nav>
      )}

      <HubList key={path} first={rows.slice(0, HUB_FIRST)} total={rows.length} path={path} facets={hubFacets(rows)} noun={noun} />

      {children}
      <LinkGrid id="all" title={linksTitle} links={links} />

      <div className="mt-12 grid md:grid-cols-2 gap-x-12 gap-y-10 items-start">
        <About {...about} />
        {faqs.length > 0 && (
          <section>
            <h2 className={H2}>Common questions</h2>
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
    </StoreShell>
  )
}
