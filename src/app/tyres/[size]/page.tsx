import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import HubPage from '@/components/store/HubPage'
import { H2, LinkGrid } from '@/components/store/StoreShell'
import { hubRows, loadTyres } from '@/lib/hub'
import { conditionLabel } from '@/lib/partLabels'
import { SITE_URL } from '@/lib/siteUrl'
import {
  brandSlug, parseTyreSizeSlug, sameDiameterSizes, tally, tyreAliases, tyreBrandOf,
  tyreGeometry, tyreLabel, tyreSearchLabel, tyreSizeOf, tyreSizeSlug, type TyreSize,
} from '@/lib/tyreSizes'

// Tyre size landing pages — /tyres/165-70-r14 for "165 70 r14 tyre price in
// sri lanka". Since 2026-12-04 each page says what is true of ITS size only:
// the size as people type it, the brands/conditions/shops in stock, the
// tyre's own measurements, and in-stock sizes of nearly the same overall
// diameter (src/lib/tyreSizes.ts). Never a fitment claim.
export const revalidate = 86400 // daily backstop; a stock change refreshes the page at once (revalidateProductPage, src/lib/stock.ts)

type Props = { params: Promise<{ size: string }> }

const load = cache(async (slug: string) => {
  const size = parseTyreSizeSlug(slug)
  if (!size) return null
  const all = await loadTyres()
  const items = all.filter(r => tyreSizeSlug(tyreSizeOf(r)) === slug)
  if (!items.length) return null
  // Every in-stock size, with its count
  const sizes = new Map<string, { size: TyreSize; count: number }>()
  for (const r of all) {
    const s = tyreSizeOf(r), k = tyreSizeSlug(s)
    sizes.set(k, { size: s, count: (sizes.get(k)?.count || 0) + 1 })
  }
  // A brand links to its page only when that page exists: the make hub reads `make`
  const brandPages = new Set(all.filter(r => r.make).map(r => tyreBrandOf(r)!))
  return { size, items, sizes, brandPages }
})

export async function generateStaticParams() {
  const all = await loadTyres()
  return [...new Set(all.map(r => tyreSizeSlug(tyreSizeOf(r))))].map(size => ({ size }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { size: slug } = await params
  const d = await load(slug)
  if (!d) return { title: 'Tyres Not Found', robots: { index: false, follow: false } }
  const { size, items } = d
  const n = items.length
  const brands = tally(items.map(tyreBrandOf)).map(([b]) => b)
  const title = `${tyreSearchLabel(size)} Tyre Price in Sri Lanka (${tyreLabel(size)})`
  const description =
    `${n} ${tyreLabel(size)} tyre${n === 1 ? '' : 's'} in stock in Sri Lanka` +
    (brands.length ? `: ${brands.slice(0, 4).join(', ')}` : '') + '. ' +
    `See photos, brand and condition, then WhatsApp the shop for today's ${tyreSearchLabel(size)} price.`
  const url = `${SITE_URL}/tyres/${slug}`
  return {
    title,
    description,
    openGraph: { title: `${title} | kuruma.lk`, description, url, siteName: 'kuruma.lk', type: 'website', locale: 'en_LK' },
    twitter: { card: 'summary_large_image', title: `${title} | kuruma.lk`, description },
    alternates: { canonical: url },
  }
}

const pct = (v: number) => Math.abs(v) < 0.05 ? 'same' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`

export default async function TyreSizePage({ params }: Props) {
  const { size: slug } = await params
  const d = await load(slug)
  if (!d) notFound()
  const { size, items, sizes, brandPages } = d

  const label = tyreLabel(size)
  const typed = tyreSearchLabel(size)
  const g = tyreGeometry(size)
  const n = items.length

  // Facts from the listings themselves
  const brands = tally(items.map(tyreBrandOf))
  const conditions = tally(items.map(r => conditionLabel(r.condition)))
  const origins = tally(items.map(r => r.origin_country))
  const shops = tally(items.map(r => r.vendor?.name))
  const list = (rows: [string, number][]) => rows.map(([k, c]) => `${k} (${c})`).join(', ')

  const others = [...sizes.values()]
  const close = sameDiameterSizes(size, others.map(o => o.size)).slice(0, 8)
  const sameRim = others
    .filter(o => o.size.rim === size.rim && tyreSizeSlug(o.size) !== slug)
    .sort((a, b) => a.size.width - b.size.width || a.size.profile - b.size.profile)

  const facts = [
    `kuruma.lk has ${n} ${label} tyre${n === 1 ? '' : 's'} in stock` +
      (shops.length ? ` at ${shops.map(([k]) => k).join(' and ')}` : '') + '.',
    brands.length ? `Brands: ${list(brands)}.` : '',
    conditions.length ? `Condition: ${list(conditions)}.` : '',
    origins.length ? `Made in: ${list(origins)}.` : '',
  ].filter(Boolean)

  const faqs = [
    {
      q: `What is the price of a ${typed} tyre in Sri Lanka?`,
      a: `Tyre prices move with imports and the exchange rate, so the shops quote today's price on request. ` +
        `There ${n === 1 ? 'is' : 'are'} ${n} ${label} tyre${n === 1 ? '' : 's'} in stock now` +
        (brands.length ? ` (${brands.map(([b]) => b).join(', ')})` : '') +
        `; tap one for its photos and part ID, then message the shop on WhatsApp. There is no obligation.`,
    },
    {
      q: `What does ${label} mean?`,
      a: `${size.width} mm wide; a sidewall ${size.profile}% of the width, about ${g.sidewall} mm tall; ` +
        `for a ${size.rim}-inch rim. The whole tyre stands about ${g.diameter} mm high and turns about ${g.revsPerKm} times per kilometre.`,
    },
    ...(close.length ? [{
      q: `Is there another size close to ${label}?`,
      a: `In stock now with an overall height within 3% of ${label}: ` +
        close.map(c => `${tyreLabel(c.size)} (${pct(c.diffPct)})`).join(', ') +
        `. A different size changes the speedometer reading and must suit your rim and load, so have a tyre fitter confirm it for your vehicle.`,
    }] : []),
  ]

  const url = `${SITE_URL}/tyres/${slug}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${typed} Tyre Price in Sri Lanka`,
    url,
    numberOfItems: n,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: 'Tyres', item: `${SITE_URL}/tyres` },
        { '@type': 'ListItem', position: 3, name: `${label} Tyres`, item: url },
      ],
    },
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: items.filter(p => p.slug).slice(0, 30).map((p, i) => ({
        '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/product/${p.slug}`, name: p.name,
      })),
    },
  }
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  }

  const dl = [
    ['Width', `${size.width} mm`],
    ['Sidewall', `${size.profile}% of the width, about ${g.sidewall} mm`],
    ['Rim', `${size.rim} inch`],
    ['Overall height', `about ${g.diameter} mm`],
    ['Once around', `about ${g.circumference} mm`],
    ['Turns per km', `about ${g.revsPerKm}`],
  ]

  return (
    <HubPage
      title={`${typed} Tyre Price`} sub={`In Sri Lanka. Also written ${tyreAliases(size).join(', ')}`} path={`/tyres/${slug}`} rows={hubRows(items, true)} noun="tyres"
      all={{ label: 'All sizes', href: '/tyres' }} here={label}
      links={sameRim.map(o => ({ label: tyreLabel(o.size), href: `/tyres/${tyreSizeSlug(o.size)}`, count: o.count }))}
      linksTitle={`Other ${size.rim} inch sizes in stock`} moreLabel="More sizes"
      about={{ title: `${label} tyres in stock`, paragraphs: [facts.join(' '), `Prices follow the market, so message the shop on WhatsApp for today's ${typed} price. Quotes are free.`] }}
      faqs={faqs} jsonLd={[jsonLd, faqJsonLd]}
      crumbs={[{ name: 'Home', href: '/' }, { name: 'Tyres', href: '/tyres' }, { name: `${label} tyres`, href: `/tyres/${slug}` }]}
    >
      <LinkGrid title={`${label} by brand`} links={brands.filter(([b]) => brandPages.has(b)).map(([b, count]) => ({ label: `${b} tyres`, href: `/${brandSlug(b)}`, count }))} />
      <section className="mt-12">
        <h2 className={H2}>What {label} means</h2>
        <dl className="mt-2 grid md:grid-cols-2 gap-x-12">
          {dl.map(([k, v]) => <div key={k} className="flex justify-between gap-5 py-3 border-b border-[#E3E4E8]"><dt className="text-[#565C66]">{k}</dt><dd className="font-semibold text-right">{v}</dd></div>)}
        </dl>
        <p className="mt-3 text-[#565C66]">Check the size printed on the side of your present tyre before you buy.</p>
      </section>
      <LinkGrid title="Nearly the same height, in stock" links={close.map(c => ({ label: tyreLabel(c.size), href: `/tyres/${tyreSizeSlug(c.size)}`, note: pct(c.diffPct) }))}
        note={`Within 3% of ${label}. A different size changes the speedometer reading and must suit your rim and load, so have a tyre fitter confirm it for your vehicle.`} />
    </HubPage>
  )
}
