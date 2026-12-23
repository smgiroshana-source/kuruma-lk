import type { Metadata } from 'next'
import PartCard from '@/components/store/PartCard'
import { GRID } from '@/components/store/grid'
import StoreShell, { About, H2, LinkGrid, PageTitle, PILL_LINK, STRIP } from '@/components/store/StoreShell'
import { hubRows, loadTyres } from '@/lib/hub'
import { SITE_URL } from '@/lib/siteUrl'
import { brandSlug, tally, tyreBrandOf, tyreLabel, tyreSizeOf, tyreSizeSlug, type TyreSize } from '@/lib/tyreSizes'

// Tyre hub — lists every size currently in stock, linking to /tyres/[size].
// Sri Lankan tyre buyers search by size ("195/65R15 price in sri lanka");
// this page + the size pages capture those queries.
export const revalidate = 86400 // daily backstop; a stock change refreshes the hub at once (revalidateProductPage, src/lib/stock.ts)

export const metadata: Metadata = {
  title: 'Tyre Price in Sri Lanka — All Sizes In Stock',
  description:
    'Browse tyres in stock in Sri Lanka by size and brand. ' +
    'Tyre prices follow the market daily, so message the seller on WhatsApp for today\'s best price. kuruma.lk.',
  alternates: { canonical: `${SITE_URL}/tyres` },
  openGraph: {
    title: 'Tyre Price in Sri Lanka — All Sizes In Stock | kuruma.lk',
    description: 'Browse in-stock tyres by size. Message the seller for today\'s best market price.',
    url: `${SITE_URL}/tyres`, siteName: 'kuruma.lk', type: 'website', locale: 'en_LK',
  },
}

export default async function TyresPage() {
  const tyres = await loadTyres()
  const sizes = new Map<string, { size: TyreSize; count: number }>()
  for (const t of tyres) {
    const size = tyreSizeOf(t), k = tyreSizeSlug(size)
    sizes.set(k, { size, count: (sizes.get(k)?.count || 0) + 1 })
  }
  // Grouped by rim, the first number people know about their wheel
  const rims = [...new Set([...sizes.values()].map(s => s.size.rim))].sort((a, b) => a - b).map(rim => ({
    rim, links: [...sizes.values()].filter(s => s.size.rim === rim)
      .sort((a, b) => a.size.width - b.size.width || a.size.profile - b.size.profile)
      .map(s => ({ label: tyreLabel(s.size), href: `/tyres/${tyreSizeSlug(s.size)}`, count: s.count })),
  }))
  // A brand's page reads `make`, so only those are linked
  const brands = tally(tyres.filter(r => r.make).map(tyreBrandOf)).map(([b, count]) => ({ label: b, href: `/${brandSlug(b)}`, count }))

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Tyres Sri Lanka — All Sizes',
    url: `${SITE_URL}/tyres`,
    numberOfItems: sizes.size,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: 'Tyres', item: `${SITE_URL}/tyres` },
      ],
    },
  }

  return (
    <StoreShell jsonLd={[jsonLd]} crumbs={[{ name: 'Home', href: '/' }, { name: 'Tyres', href: '/tyres' }]}>
      <PageTitle title="Tyres in Sri Lanka" sub={`${tyres.length} kinds of tyre in stock, in ${sizes.size} sizes`} />
      <nav aria-label="Rim size" className={`mt-4 ${STRIP}`}>
        {rims.map(r => <a key={r.rim} href={`#r${r.rim}`} className={PILL_LINK}>{r.rim} inch</a>)}
      </nav>
      {rims.map((r, i) => <LinkGrid key={r.rim} id={`r${r.rim}`} title={`${r.rim} inch`} links={r.links} className={i ? 'mt-9' : 'mt-7'} />)}

      <section className="mt-12">
        <h2 className={H2}>Just in</h2>
        <div className={`mt-3.5 ${GRID}`}>{hubRows(tyres.slice(0, 20), true).map(p => <PartCard key={p.id} part={p} />)}</div>
      </section>

      <LinkGrid title="Tyres by brand" links={brands} />
      <div className="mt-12"><About title="Buying tyres in Sri Lanka" paragraphs={[
        'Your size is printed on the side of your current tyre. 195/65R15 means 195 mm wide, a sidewall 65% of the width, for a 15 inch rim. Match all three numbers.',
        'Tyre prices change with imports and the exchange rate, so the shops quote today’s price when you ask. Open a tyre and message the shop on WhatsApp. Quotes are free.',
      ]} /></div>
    </StoreShell>
  )
}
