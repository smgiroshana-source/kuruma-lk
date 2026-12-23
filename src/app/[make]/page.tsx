import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import HubPage from '@/components/store/HubPage'
import { brandKind } from '@/lib/brandKind'
import { hubRows, loadHub } from '@/lib/hub'
import { hubDisplay } from '@/lib/hubSlug'
import { hubSlug, PART_PAGE_MIN } from '@/lib/partPages'
import { SITE_URL } from '@/lib/siteUrl'
import { createAdminClient } from '@/lib/supabase/admin'

export const revalidate = 86400 // daily backstop; a stock change refreshes the hub at once (revalidateProductPage, src/lib/stock.ts)


type Props = { params: Promise<{ make: string }> }

/**
 * "toyota" → "Toyota"
 * "mercedes-benz" → "Mercedes-Benz"
 */
function slugToDisplayName(slug: string): string {
  return slug
    .split('-')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join('-')
}

/** Build all make slug paths at deploy time from the DB */
export async function generateStaticParams() {
  const admin = createAdminClient()
  const { data } = await (admin.from('products') as any)
    .select('make')
    .eq('is_active', true)
    .gt('quantity', 0)

  const makes = [
    ...new Set(
      (data || [])
        .map((p: any) => p.make as string | null)
        .filter(Boolean) as string[],
    ),
  ]

  return makes.map((make) => ({
    make: make.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
  }))
}

const loadMake = (makeSlug: string) => loadHub(makeSlug)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { make: makeSlug } = await params
  const displayName = slugToDisplayName(makeSlug)

  const products = await loadMake(makeSlug)
  const count = products?.length || 0
  if (!count) {
    return { title: 'Parts Not Found', robots: { index: false, follow: false } }
  }

  // A tyre/tube brand is named for what it sells (src/lib/brandKind.ts)
  const kind = brandKind(products)
  if (kind.isTyreBrand) {
    const noun = kind.noun
    const sizeList = kind.sizes.slice(0, 6).map(s => s.label).join(', ')
    const title = `${displayName} ${noun} Sri Lanka — Price & Sizes`
    const description =
      `${count} ${displayName} ${noun.toLowerCase()} in stock in Sri Lanka` +
      (sizeList ? `: ${sizeList}${kind.sizes.length > 6 ? ' and more' : ''}. ` : '. ') +
      `Prices follow the market — message the shop on WhatsApp for today's price.`
    return {
      title,
      description,
      keywords: [
        `${displayName} ${noun.toLowerCase()} Sri Lanka`, `${displayName} ${noun.toLowerCase()} price Sri Lanka`,
        `${displayName} tyre price`, ...kind.sizes.slice(0, 4).map(s => `${displayName} ${s.label}`),
      ],
      openGraph: { title: `${title} | kuruma.lk`, description, url: `${SITE_URL}/${makeSlug}`, siteName: 'kuruma.lk', type: 'website', locale: 'en_LK' },
      twitter: { card: 'summary_large_image', title: `${title} | kuruma.lk`, description },
      alternates: { canonical: `${SITE_URL}/${makeSlug}` },
    }
  }

  const title = `${displayName} Spare Parts Sri Lanka — Prices & Stock` // 2026-11-29: the searched words
  const description =
    `Shop ${count} ${displayName} spare parts & accessories in Sri Lanka. ` +
    `New-genuine, reconditioned & aftermarket parts from trusted dealers. ` +
    `Buy ${displayName} auto parts online at kuruma.lk.`

  return {
    title,
    description,
    keywords: [
      `${displayName} parts Sri Lanka`,
      `${displayName} spare parts`,
      `buy ${displayName} parts online Sri Lanka`,
      `${displayName} auto parts`,
      `${displayName} spare parts price Sri Lanka`,
      `${displayName} genuine parts`,
      `${displayName} reconditioned parts Sri Lanka`,
    ],
    openGraph: {
      title: `${displayName} Parts Sri Lanka | kuruma.lk`,
      description,
      url: `${SITE_URL}/${makeSlug}`,
      siteName: 'kuruma.lk',
      type: 'website',
      locale: 'en_LK',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${displayName} Parts Sri Lanka | kuruma.lk`,
      description,
    },
    alternates: { canonical: `${SITE_URL}/${makeSlug}` },
  }
}

export default async function MakePage({ params }: Props) {
  const { make: makeSlug } = await params
  const displayName = slugToDisplayName(makeSlug)

  // ALL in-stock parts (the old .limit(500) truncated browsing AND made the
  // header read a flat "500" for Toyota 1819, Suzuki 2739…)
  const products = await loadMake(makeSlug)

  // No products → proper 404 (also blocks random slugs like /blahblah)
  if (!products || products.length === 0) notFound()

  const count = products.length
  const kind = brandKind(products)
  const noun = kind.noun
  const shops = [...new Set(products.map((p: any) => p.vendor?.name).filter(Boolean))] as string[]
  const sizeList = kind.sizes.map(s => s.label)

  // FAQ shown on the page AND mirrored into FAQPage schema (Google requires the
  // schema's text to be visible on the page). Only facts on record.
  const faqs = kind.isTyreBrand ? [
    {
      q: `Where can I buy ${displayName} ${noun.toLowerCase()} in Sri Lanka?`,
      a: `${count} ${displayName} ${noun.toLowerCase()} ${count === 1 ? 'is' : 'are'} in stock on kuruma.lk${shops.length ? ` at ${shops.join(' and ')}` : ''}. Pick the size on this page and message the shop by WhatsApp or phone.`,
    },
    ...(sizeList.length ? [{
      q: `Which ${displayName} tyre sizes are in stock?`,
      a: `In stock now: ${sizeList.join(', ')}. Stock changes daily — the list on this page is always current.`,
    }] : []),
    {
      q: `How much do ${displayName} ${noun.toLowerCase()} cost in Sri Lanka?`,
      a: `Tyre and tube prices follow the market and change often, so most listings say "Ask Price". Message the shop for today's price — quotes are free.`,
    },
    {
      q: `How do I find my tyre size?`,
      a: `It is printed on the sidewall of your current tyre, for example 185/65R15: 185 mm wide, a sidewall 65% of the width, for a 15-inch rim. Match all three numbers.`,
    },
  ] : [
    {
      q: `Where can I buy ${displayName} spare parts in Sri Lanka?`,
      a: `kuruma.lk lists ${count} ${displayName} part${count === 1 ? '' : 's'} and accessories from verified Sri Lankan dealers. Browse the parts on this page, then contact the seller directly by WhatsApp or phone to buy.`,
    },
    {
      q: `Are these ${displayName} parts genuine or reconditioned?`,
      a: `You'll find new-genuine, brand-new aftermarket, and quality reconditioned ${displayName} parts. Every listing clearly shows its condition so you can choose what suits your budget.`,
    },
    {
      q: `How much do ${displayName} spare parts cost in Sri Lanka?`,
      a: `Prices follow the market and each part's condition, so most are quoted on request. Message the shop on WhatsApp with the part ID for today's price. Quotes are free.`,
    },
    {
      q: `Is island-wide delivery available for ${displayName} parts?`,
      a: `Most dealers on kuruma.lk arrange delivery across Sri Lanka. Confirm delivery and payment options with the seller when you contact them.`,
    },
  ]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${displayName} ${noun} Sri Lanka`,
    description: kind.isTyreBrand ? `${displayName} ${noun.toLowerCase()} in stock in Sri Lanka on kuruma.lk` : `${displayName} spare parts available in Sri Lanka on kuruma.lk`,
    url: `${SITE_URL}/${makeSlug}`,
    numberOfItems: count,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: `${displayName} ${noun}`, item: `${SITE_URL}/${makeSlug}` },
      ],
    },
  }

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  }

  // The way in: a car make leads to its cars, a tyre brand to its sizes
  const cars = new Map<string, { label: string; href: string; count: number }>()
  for (const p of products) {
    const slug = hubSlug(p.model || '')
    if (!slug) continue
    const c = cars.get(slug) || { label: hubDisplay(slug, p.model), href: `/${makeSlug}/${slug}`, count: 0 }
    c.count++; cars.set(slug, c)
  }
  const links = kind.isTyreBrand
    ? kind.sizes.map(s => ({ label: s.label, href: `/tyres/${s.slug}`, count: s.count }))
    : [...cars.values()].filter(c => c.count >= PART_PAGE_MIN).sort((a, b) => b.count - a.count)
  const lower = noun.toLowerCase()

  return (
    <HubPage
      title={`${displayName} ${noun}`} sub="Prices and stock in Sri Lanka" path={`/${makeSlug}`} rows={hubRows(products)} noun={lower}
      links={links} linksTitle={kind.isTyreBrand ? `${displayName} sizes in stock` : `${displayName} parts by car`} moreLabel={kind.isTyreBrand ? 'All sizes' : 'All cars'}
      about={kind.isTyreBrand ? {
        title: `${displayName} ${noun} in Sri Lanka`,
        paragraphs: [`${count.toLocaleString('en-US')} ${displayName} ${lower} ${count === 1 ? 'is' : 'are'} in stock on kuruma.lk${shops.length ? ` at ${shops.join(' and ')}` : ''}. Match the size printed on the side of your current tyre.`,
          `Prices follow the market, so message the shop on WhatsApp for today's price. Quotes are free.`],
      } : {
        title: `${displayName} spare parts in Sri Lanka`,
        paragraphs: [`kuruma.lk has ${count.toLocaleString('en-US')} ${displayName} part${count === 1 ? '' : 's'} in stock${shops.length ? ` from ${shops.join(' and ')}` : ''}: new genuine, new aftermarket and reconditioned.` +
          (links.length ? ` The most stocked cars are ${links.slice(0, 5).map(l => l.label).join(', ')}.` : ''),
          `Pick your car first, then the kind of part. Each part's page has its photos, condition and part ID. Send that ID to the shop on WhatsApp for today's price.`],
      }}
      faqs={faqs} jsonLd={[jsonLd, faqJsonLd]}
      crumbs={[{ name: 'Home', href: '/' }, ...(kind.isTyreBrand ? [{ name: 'Tyres', href: '/tyres' }] : []), { name: `${displayName} ${noun}`, href: `/${makeSlug}` }]}
    />
  )
}
