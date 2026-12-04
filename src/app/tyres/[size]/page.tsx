import { storefrontImages } from '@/lib/damage'
import type { Metadata } from 'next'
import CardImg from '@/components/CardImg'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import ProductThumb from '@/components/ProductThumb'
import { SITE_URL } from '@/lib/siteUrl'
import { safeJsonLd } from '@/lib/security'
import { withPublicShops } from '@/lib/shopName'
import {
  brandSlug, parseTyreSizeSlug, sameDiameterSizes, tally, tyreAliases, tyreBrandOf,
  tyreGeometry, tyreLabel, tyreSearchLabel, tyreSizeSlug, type TyreSize,
} from '@/lib/tyreSizes'

// Tyre size landing pages — /tyres/165-70-r14 for "165 70 r14 tyre price in
// sri lanka". Since 2026-12-04 each page says what is true of ITS size only:
// the size as people type it, the brands/conditions/shops in stock, the
// tyre's own measurements, and in-stock sizes of nearly the same overall
// diameter (src/lib/tyreSizes.ts). Never a fitment claim.
export const revalidate = 86400 // daily backstop; a stock change refreshes the page at once (revalidateProductPage, src/lib/stock.ts)

type Props = { params: Promise<{ size: string }> }

// One read per render (metadata + page): every in-stock tyre with a full size
// (about a hundred rows), so the related sizes come from the same read.
const loadTyres = cache(async () => {
  const admin = createAdminClient()
  const { data, error } = await (admin.from('products') as any)
    .select('id, name, sku, make, tyre_brand, condition, quantity, slug, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, category, created_at, vendor:vendors(name, slug), images:product_images(url, sort_order, is_damage, damage_resolved_at)')
    .eq('is_active', true).gt('quantity', 0)
    .not('tyre_width', 'is', null).not('tyre_profile', 'is', null).not('tyre_rim', 'is', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return withPublicShops((data || []) as any[])
})

const sizeOf = (r: any): TyreSize => ({ width: r.tyre_width, profile: r.tyre_profile, rim: r.tyre_rim })

const load = cache(async (slug: string) => {
  const size = parseTyreSizeSlug(slug)
  if (!size) return null
  const all = await loadTyres()
  const items = all.filter(r => tyreSizeSlug(sizeOf(r)) === slug)
  if (!items.length) return null
  // Every in-stock size, with its count
  const sizes = new Map<string, { size: TyreSize; count: number }>()
  for (const r of all) {
    const s = sizeOf(r), k = tyreSizeSlug(s)
    sizes.set(k, { size: s, count: (sizes.get(k)?.count || 0) + 1 })
  }
  // A brand links to its page only when that page exists: the make hub reads `make`
  const brandPages = new Set(all.filter(r => r.make).map(r => tyreBrandOf(r)!))
  return { size, items, sizes, brandPages }
})

export async function generateStaticParams() {
  const all = await loadTyres()
  return [...new Set(all.map(r => tyreSizeSlug(sizeOf(r))))].map(size => ({ size }))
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

const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`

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
  const conditions = tally(items.map(r => r.condition))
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
    conditions.length ? `Condition: ${list(conditions).replace(/New-Other/g, 'New (other)')}.` : '',
    origins.length ? `Made in: ${list(origins)}.` : '',
  ].filter(Boolean)

  const faqs = [
    {
      q: `What is the price of a ${typed} tyre in Sri Lanka?`,
      a: `Tyre prices move with imports and the exchange rate, so the shops quote today's price on request. ` +
        `There ${n === 1 ? 'is' : 'are'} ${n} ${label} tyre${n === 1 ? '' : 's'} in stock now` +
        (brands.length ? ` (${brands.map(([b]) => b).join(', ')})` : '') +
        ` — tap one for its photos and part ID, then message the shop on WhatsApp. There is no obligation.`,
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
        `. A different size changes the speedometer reading and must suit your rim and load — have a tyre fitter confirm it for your vehicle.`,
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

  const chip = 'bg-white border border-slate-200 hover:border-orange-400 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 transition-colors'

  return (
    <div className="min-h-screen bg-slate-50">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />
      <div className="max-w-5xl mx-auto px-4 py-8">
        <nav className="text-xs text-slate-400 mb-3">
          <Link href="/" className="hover:text-orange-500">Home</Link> <span className="mx-1">›</span>
          <Link href="/tyres" className="hover:text-orange-500">Tyres</Link> <span className="mx-1">›</span>
          <span className="text-slate-600 font-semibold">{label}</span>
        </nav>
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900">
          {typed} Tyre Price <span className="text-slate-400 font-semibold text-lg">in Sri Lanka</span>
        </h1>
        <p className="text-xs text-slate-400 mt-1">Also written {tyreAliases(size).join(' · ')}</p>
        <p className="text-sm text-slate-600 mt-3 max-w-3xl leading-relaxed">{facts.join(' ')}</p>
        <p className="text-sm text-slate-500 mt-1 max-w-3xl">
          Prices follow the market daily — message the shop on WhatsApp for <strong>today&apos;s {typed} price</strong>.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-6">
          {items.map((p: any) => {
            const pics = storefrontImages(p.images)
            const img = pics.cover
            const brand = tyreBrandOf(p)
            return (
              <Link key={p.id} href={`/product/${p.slug || p.id}`}
                className="relative bg-white rounded-xl border border-slate-200 hover:border-orange-400 overflow-hidden transition-colors">
                {img
                  ? <CardImg url={img.url} alt={p.name} className="w-full aspect-square object-cover" />
                  : <ProductThumb product={p} variant="card" className="w-full aspect-square" />}
                {pics.damage.length > 0 && (
                  <span className="absolute top-2 left-2 text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-500 text-white shadow">⚠ Damage photos</span>
                )}
                <div className="p-3">
                  <p className="text-sm font-bold text-slate-900 leading-tight line-clamp-2">{p.name}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {[brand, p.condition, p.origin_country].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs font-bold text-orange-500 mt-1.5">Ask today&apos;s price →</p>
                </div>
              </Link>
            )
          })}
        </div>

        {brands.some(([b]) => brandPages.has(b)) && (
          <div className="mt-8">
            <h2 className="text-base font-black text-slate-800 mb-2">{label} brands in stock</h2>
            <div className="flex flex-wrap gap-2">
              {brands.filter(([b]) => brandPages.has(b)).map(([b, c]) => (
                <Link key={b} href={`/${brandSlug(b)}`} className={chip}>
                  {b} tyres <span className="text-slate-400 font-semibold">({c} in {label})</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="mt-8 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          <h2 className="text-lg font-black text-slate-900 mb-3">{label} size explained</h2>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm">
            {[
              ['Width', `${size.width} mm`],
              ['Profile (sidewall)', `${size.profile}% · about ${g.sidewall} mm`],
              ['Rim', `${size.rim} inch`],
              ['Overall height', `about ${g.diameter} mm`],
              ['Circumference', `about ${g.circumference} mm`],
              ['Turns per km', `about ${g.revsPerKm}`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-slate-400">{k}</dt>
                <dd className="font-bold text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-500 mt-4">
            Check the size printed on your present tyre&apos;s sidewall before you buy.
          </p>

          {close.length > 0 && (<>
            <h3 className="text-sm font-black text-slate-900 mt-6 mb-1">In stock with nearly the same overall height</h3>
            <p className="text-xs text-slate-500 mb-3">
              Within 3% of {label}. A different size changes the speedometer reading and must suit your rim and load — have a tyre fitter confirm it for your vehicle.
            </p>
            <div className="flex flex-wrap gap-2">
              {close.map(c => (
                <Link key={tyreSizeSlug(c.size)} href={`/tyres/${tyreSizeSlug(c.size)}`} className={chip}>
                  {tyreLabel(c.size)} <span className="text-slate-400 font-semibold">{pct(c.diffPct)}</span>
                </Link>
              ))}
            </div>
          </>)}

          <div className="space-y-3 mt-6">
            {faqs.map(f => (
              <div key={f.q}>
                <h3 className="text-sm font-bold text-slate-800">{f.q}</h3>
                <p className="text-sm text-slate-600 mt-0.5">{f.a}</p>
              </div>
            ))}
          </div>
        </div>

        {sameRim.length > 0 && (
          <div className="mt-8">
            <h2 className="text-base font-black text-slate-800 mb-2">Other {size.rim}-inch tyre sizes in stock</h2>
            <div className="flex flex-wrap gap-2">
              {sameRim.map(o => (
                <Link key={tyreSizeSlug(o.size)} href={`/tyres/${tyreSizeSlug(o.size)}`} className={chip}>
                  {tyreLabel(o.size)} <span className="text-slate-400 font-semibold">({o.count})</span>
                </Link>
              ))}
            </div>
          </div>
        )}
        <p className="mt-6 text-sm"><Link href="/tyres" className="font-bold text-orange-600 hover:underline">All tyre sizes in stock →</Link></p>
      </div>
    </div>
  )
}
