import type { Metadata } from 'next'
import { publicShop, withPublicShops } from '@/lib/shopName'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAllRows } from '@/lib/fetchAll'
import { storefrontImages } from '@/lib/damage'
import { safeJsonLd } from '@/lib/security'
import { SITE_URL } from '@/lib/siteUrl'
import { slugIlike, hubDisplay } from '@/lib/hubSlug'
import { groupByPart, partHeading, PART_PAGE_MIN } from '@/lib/partPages'
import MakePageClient from '../../MakePageClient'

// Car + part-type pages — /suzuki/wagon-r/front-bumper (2026-11-29). They
// answer "wagon r front bumper price in sri lanka" exactly; see src/lib/partPages.ts.
// Rendered on first visit, cached a day, refreshed at once by any stock change
// of a part on it (revalidateProductPage, src/lib/stock.ts).
export const revalidate = 86400
export async function generateStaticParams() { return [] }

type Props = { params: Promise<{ make: string; model: string; part: string }> }

const slugToDisplay = (slug: string) => slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
const slugToQuery = slugIlike // "x-trail" must find "X-Trail" (src/lib/hubSlug.ts)

// One read per render (metadata + page): the model's in-stock parts, then the group
const load = cache(async (makeSlug: string, modelSlug: string, partSlug: string) => {
  const admin = createAdminClient()
  const rows: any[] = withPublicShops(await fetchAllRows((from, to) => (admin.from('products') as any)
    .select(
      'id, name, sku, category, make, model, model_code, side, year, condition, price, show_price, quantity, slug, created_at, ' +
      'product_type, tyre_width, tyre_profile, tyre_rim, origin_country, ' +
      'vendor:vendors(id, name, slug, phone, whatsapp), images:product_images(url, sort_order, is_damage, damage_resolved_at)',
    )
    .ilike('make', slugToQuery(makeSlug))
    .ilike('model', slugToQuery(modelSlug))
    .eq('is_active', true)
    .gt('quantity', 0)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, to)))
  const groups = groupByPart(rows)
  const group = groups.find(g => g.seo.slug === partSlug) || null
  return { group, siblings: groups.filter(g => g.seo.slug !== partSlug && g.items.length >= PART_PAGE_MIN) }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { make, model, part } = await params
  const { group } = await load(make, model, part)
  if (!group) return { title: 'Parts Not Found', robots: { index: false, follow: false } }
  const full = `${slugToDisplay(make)} ${hubDisplay(model, group.items[0]?.model)}`
  const n = group.items.length
  const title = `${full} ${partHeading(group.seo)} Price in Sri Lanka`
  const conds = [...new Set(group.items.map(p => p.condition).filter(Boolean))].slice(0, 3).join(', ')
  const description =
    `${n} ${full} ${group.seo.label.toLowerCase()} part${n === 1 ? '' : 's'} in stock in Sri Lanka` +
    (conds ? ` — ${conds}` : '') + `. See photos, part IDs and condition, then WhatsApp the seller for today's price. kuruma.lk.`
  const url = `${SITE_URL}/${make}/${model}/${part}`
  return {
    title,
    description,
    // A group this small is linked from its products (never a 404) but not indexed
    robots: n >= PART_PAGE_MIN ? undefined : { index: false, follow: true },
    openGraph: { title: `${title} | kuruma.lk`, description, url, siteName: 'kuruma.lk', type: 'website', locale: 'en_LK' },
    twitter: { card: 'summary_large_image', title: `${title} | kuruma.lk`, description },
    alternates: { canonical: url },
  }
}

export default async function PartTypePage({ params }: Props) {
  const { make, model, part } = await params
  const { group, siblings } = await load(make, model, part)
  if (!group) notFound()

  const makeName = slugToDisplay(make)
  const modelName = hubDisplay(model, group.items[0]?.model)
  const full = `${makeName} ${modelName}`
  const label = group.seo.label
  const heading = `${full} ${partHeading(group.seo)}`
  const items = group.items
  const n = items.length

  const products = items.map((p: any) => {
    const cover = storefrontImages(p.images).cover
    return { ...p, images: cover ? [cover] : [] }
  })

  // Facts from the listings themselves — no filler (src/lib/productDescription.ts rule)
  const tally = (vals: (string | null | undefined)[]) => {
    const m = new Map<string, number>()
    for (const v of vals) { const k = String(v || '').trim(); if (k) m.set(k, (m.get(k) || 0) + 1) }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const conditions = tally(items.map(p => p.condition))
  const codes = tally(items.map(p => (p.model_code || '').toUpperCase())).slice(0, 8)
  const sides = tally(items.map(p => p.side))
  const shops = tally(items.map(p => p.vendor?.name))
  const list = (rows: [string, number][]) => rows.map(([k, c]) => `${c} ${k.toLowerCase()}`).join(', ')

  const paragraphs = [
    `kuruma.lk has ${n} ${full} ${label.toLowerCase()} part${n === 1 ? '' : 's'} in stock` +
      (shops.length ? ` from ${shops.map(([k]) => k).join(' and ')}` : '') +
      (conditions.length ? ` — ${list(conditions)}` : '') + '.',
    codes.length ? `Model codes on these listings: ${codes.map(([k, c]) => `${k} (${c})`).join(', ')}. The model code is on your car's chassis plate — match it before you buy, as parts often differ between generations.` : '',
    sides.length ? `Sides listed: ${list(sides)}. Lights, mirrors, doors and arms are made for one side — check the photos and the side on each listing.` : '',
    `Prices change with the market and with each part's condition, so they are quoted on request. Tap a part for its photos and part ID, then message the seller on WhatsApp for today's price — there is no obligation.`,
  ].filter(Boolean)

  const url = `${SITE_URL}/${make}/${model}/${part}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${heading} Price in Sri Lanka`,
    url,
    numberOfItems: n,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: `${makeName} Parts`, item: `${SITE_URL}/${make}` },
        { '@type': 'ListItem', position: 3, name: `${modelName} Parts`, item: `${SITE_URL}/${make}/${model}` },
        { '@type': 'ListItem', position: 4, name: label, item: url },
      ],
    },
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: products.filter((p: any) => p.slug).slice(0, 30).map((p: any, i: number) => ({
        '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/product/${p.slug}`, name: p.name,
      })),
    },
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <MakePageClient
        makeSlug={make}
        displayName={heading}
        heading={heading}
        crumbs={[{ name: `${makeName} Parts`, href: `/${make}` }, { name: `${modelName} Parts`, href: `/${make}/${model}` }]}
        products={products}
        intro={{ title: `${full} ${label} in Sri Lanka`, paragraphs }}
        partLinks={siblings.slice(0, 30).map(g => ({ label: g.seo.label, href: `/${make}/${model}/${g.seo.slug}`, count: g.items.length }))}
        partLinksTitle={`Other ${full} parts`}
      />
    </>
  )
}
