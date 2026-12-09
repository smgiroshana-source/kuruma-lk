import { storefrontImages } from '@/lib/damage'
import { publicShop, withPublicShops } from '@/lib/shopName'
import type { Metadata } from 'next'
import { safeJsonLd } from '@/lib/security'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { isUUID } from '@/lib/slug'
import { pgSafe } from '@/lib/security'
import { cache } from 'react'
import ProductDetailClient from './ProductDetail'
import { SITE_URL } from '@/lib/siteUrl'
import { describeProduct } from '@/lib/productDescription'
import { partPageOf } from '@/lib/partPages'
import { similarInStockPath } from '@/lib/soldRedirect'

// Product pages are cached (ISR) and refreshed on demand whenever the product,
// its photos or its stock changes (revalidateProductPage, src/lib/stock.ts),
// so the timed refresh is only a backstop. 7 days keeps ISR writes far under
// the Vercel free quota even if Google crawls every page (6,300 pages).
export const revalidate = 604800

// No paths at build time — each page is rendered on its first visit, then
// served from the cache. Without this Next.js rendered every product page on
// every request and ignored `revalidate`: Vercel served them "no-store", a
// function call and two database reads per view (security/speed check
// 2026-11-04). The make and tyre pages already did this and were cached.
export async function generateStaticParams() {
  return []
}

type Props = {
  params: Promise<{ id: string }>
}

/** Look up a product by slug OR UUID. Returns {data, error} like any Supabase query. */
async function findProduct(admin: ReturnType<typeof createAdminClient>, idOrSlug: string, select: string) {
  // Cast to any because the `slug` column may not yet be in the generated Supabase types.
  const base = (admin.from('products') as any).select(select).eq('is_active', true)
  const q = isUUID(idOrSlug) ? base.eq('id', idOrSlug) : base.eq('slug', idOrSlug)
  return q.single() as Promise<{ data: any; error: any }>
}

// Everything the page shows, read ONCE per render: metadata, JSON-LD and the
// page itself used to run three separate queries for the same row.
const PUBLIC_SELECT = 'id, vendor_id, parent_product_id, sku, name, description, category, make, model, model_code, year, condition, side, color, oem_code, price, show_price, quantity, slug, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, created_at, vendor:vendors(id, name, slug, location, phone, whatsapp), images:product_images(id, url, sort_order, is_damage, damage_resolved_at)'
const loadProduct = cache(async (idOrSlug: string) => {
  const r = await findProduct(createAdminClient(), idOrSlug, PUBLIC_SELECT)
  return r.data ? { ...r, data: withPublicShops([r.data])[0] } : r
})

// Dynamic SEO metadata for each product
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params

  try {
    const { data: product } = await loadProduct(id)

    if (!product) {
      return {
        title: 'Product Not Found',
        description: 'This product could not be found on kuruma.lk',
      }
    }

    const images = storefrontImages(product.images as any[]).all
    const imageUrl = images[0]?.url || `${SITE_URL}/og-image.jpg`
    const vehicle = [product.make, product.model, product.year].filter(Boolean).join(' ')
    const vendorName = (product.vendor as any)?.name || ''
    const vendorLocation = (product.vendor as any)?.location || ''
    const priceText = product.show_price && product.price ? `Rs.${Number(product.price).toLocaleString()}` : ''

    // Canonical always points to the slug URL (or UUID if no slug yet)
    const canonicalSlug = (product as any).slug || id
    const canonicalUrl = `${SITE_URL}/product/${canonicalSlug}`

    // Written the way people search (2026-11-29, Search Console): "<part> price
    // in sri lanka". The condition only when the name doesn't already say it.
    const cond = String(product.condition || '')
    const conditionLabel = cond && !String(product.name).toLowerCase().includes(cond.toLowerCase()) ? ` (${cond})` : ''
    const title = `${product.name}${conditionLabel} Price in Sri Lanka`
    // Per-product uniqueness first: lead with the seller's own description text
    // when it exists (Search Console flagged the old one-template-fits-all
    // descriptions as thin/duplicate), then layer part-specific facts.
    const ownDesc = (product.description || '').replace(/\s+/g, ' ').trim()
    const tyreSize = product.tyre_width && product.tyre_profile && product.tyre_rim
      ? `${product.tyre_width}/${product.tyre_profile}R${product.tyre_rim}` : ''
    const facts = [
      product.model_code ? `Model code ${product.model_code}` : '',
      tyreSize ? `Size ${tyreSize}` : '',
      product.origin_country ? `Imported from ${product.origin_country}` : '',
      `Part ID ${product.sku}`,
    ].filter(Boolean).join(' · ')
    // No own text (96% of products): the written summary (src/lib/productDescription.ts)
    const copy = describeProduct(product as any, product.vendor as any)
    const ownText = copy.sellerNotes.replace(/\s+/g, ' ').trim()
    const description = ownText
      ? [ownText.slice(0, 150) + (ownText.length > 150 ? '…' : ''), facts ? facts + '.' : '',
         priceText ? `Price: ${priceText}.` : `Message the seller for today's best market price.`,
         vendorName ? `Sold by ${vendorName}${vendorLocation ? ', ' + vendorLocation : ''}.` : ''].filter(Boolean).join(' ')
      : copy.summary

    return {
      title,
      description,
      // Sold-out one-of-a-kind used parts are permanently dead pages — keep
      // them reachable for direct links but out of the index (Search Console
      // reported empty stock pages as soft 404s / crawled-not-indexed).
      robots: Number(product.quantity) > 0 ? undefined : { index: false, follow: true },
      keywords: [
        product.name,
        vehicle ? `${vehicle} ${product.name}` : '',
        vehicle ? `${vehicle} parts` : '',
        vehicle ? `${vehicle} spare parts Sri Lanka` : '',
        product.category,
        product.make ? `${product.make} parts Sri Lanka` : '',
        product.condition || '',
        `${product.name} Sri Lanka`,
        `buy ${product.name} Sri Lanka`,
        'auto parts Sri Lanka',
        product.sku,
        vendorName,
      ].filter(Boolean),
      openGraph: {
        title: `${product.name} | kuruma.lk`,
        description,
        url: canonicalUrl,
        siteName: 'kuruma.lk',
        images: [{ url: imageUrl, width: 800, height: 800, alt: product.name }],
        type: 'website',
        locale: 'en_LK',
      },
      twitter: {
        card: 'summary_large_image',
        title: `${product.name} | kuruma.lk`,
        description,
        images: [imageUrl],
      },
      alternates: {
        canonical: canonicalUrl,
      },
    }
  } catch {
    return { title: 'Auto Part | kuruma.lk' }
  }
}

// JSON-LD structured data for rich snippets in Google
async function getProductJsonLd(idOrSlug: string) {
  try {
    const { data: product } = await loadProduct(idOrSlug)

    if (!product) return null

    const images = storefrontImages(product.images as any[]).all
    const imageUrls = images.map((img: any) => img.url)
    // No photo, no Product markup (2026-12-03): Google's merchant listings
    // report "Missing field image" as a critical error on every such page.
    // The page itself is unchanged; it just isn't offered as a product result.
    if (!imageUrls.length) return null
    const vendorName = (product.vendor as any)?.name || 'kuruma.lk'
    const productSlug = (product as any).slug || idOrSlug
    const productUrl = `${SITE_URL}/product/${productSlug}`

    const conditionMap: Record<string, string> = {
      'New-Genuine': 'https://schema.org/NewCondition',
      'New-Other': 'https://schema.org/NewCondition',
      'Reconditioned': 'https://schema.org/RefurbishedCondition',
      'Damaged': 'https://schema.org/DamagedCondition',
    }

    return {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description: (() => { const c = describeProduct(product as any, product.vendor as any); return [c.summary, ...c.paragraphs.slice(1, 2)].join(' ') })(),
      image: imageUrls,
      sku: product.sku,
      // The maker's part number when the listing has one — Google's "global
      // identifier" (used parts have no GTIN; never invent one)
      ...(product.oem_code ? { mpn: String(product.oem_code).trim() } : {}),
      brand: product.make ? { '@type': 'Brand', name: product.make } : undefined,
      category: product.category,
      itemCondition: conditionMap[product.condition] || 'https://schema.org/UsedCondition',
      offers: {
        '@type': 'Offer',
        url: productUrl,
        priceCurrency: 'LKR',
        price: product.show_price && product.price ? Number(product.price) : undefined,
        availability: product.quantity > 0
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
        seller: { '@type': 'Organization', name: vendorName },
      },
      additionalProperty: [
        product.model ? { '@type': 'PropertyValue', name: 'Compatible Vehicle', value: [product.make, product.model, product.year].filter(Boolean).join(' ') } : null,
        product.condition ? { '@type': 'PropertyValue', name: 'Condition', value: product.condition } : null,
      ].filter(Boolean),
    }
  } catch {
    return null
  }
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params

  const admin = createAdminClient()

  if (isUUID(id)) {
    // UUID-based URL — look up the product and redirect to its slug.
    const { data } = await admin
      .from('products')
      .select('slug')
      .eq('id', id)
      .eq('is_active', true)
      .single()
    if (!data) notFound()           // Product deleted or hidden → proper 404 (not soft 404)
    // 308, not 307: a slug never changes once set, so Google should move the
    // old /product/<uuid> record onto it (2026-12-07 — 124 WHEEL MART imports
    // had no slug and lived at their UUID until then).
    if (data!.slug) permanentRedirect(`/product/${data!.slug}`)
    // No slug yet — fall through and render with UUID
  }

  // Full product for the server-rendered details section below (also serves as
  // the slug-existence check → proper 404 for unknown slugs).
  const { data: product } = await loadProduct(id)
  if (!product) notFound()

  // Sold out → similar parts in stock (owner, 2026-12-09; src/lib/soldRedirect.ts).
  // 307, not 308: the part can come back (a return), and the sale already
  // rebuilds this cached page. If the lookup fails, the page renders as before.
  if (!(Number(product.quantity) > 0)) {
    let to: string | null = null
    try { to = await similarInStockPath(admin as any, product) } catch { to = null }
    if (to) redirect(`${to}?sold=${encodeURIComponent(String(product.sku || ''))}`)
  }

  // Related parts, read here so the cached page carries everything the
  // browser shows — the page used to fetch /api/products/[id] after loading
  // (an uncached function call on every view, and a blank gallery for Google).
  const { data: related } = await admin
    .from('products')
    .select('id, name, price, show_price, category, condition, make, model, slug, images:product_images(url, sort_order, is_damage, damage_resolved_at)')
    .eq('is_active', true)
    .neq('id', product.id)
    .or(`vendor_id.eq.${product.vendor_id},category.eq."${pgSafe(product.category)}"`)
    .gt('quantity', 0)
    .limit(8)
  // Pieces taken off this part, or the part this piece came off (2026-12-05):
  // a bumper still called "Complete" whose lights were sold separately must
  // say so to the buyer. From "Remove a piece" (product_part_outs).
  const [{ data: removedRows }, { data: fromRow }] = await Promise.all([
    admin.from('product_part_outs')
      .select('quantity, description, created_at, child:products!child_product_id(id, slug, sku, name, is_active, quantity)')
      .eq('parent_product_id', product.id).order('created_at'),
    product.parent_product_id
      ? admin.from('products').select('id, slug, sku, name, is_active').eq('id', product.parent_product_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const pieces = {
    removed: ((removedRows as any[]) || []).map(r => ({
      name: r.child?.name || r.description,
      sku: r.child?.sku || null,
      quantity: Number(r.quantity) || 1,
      href: r.child?.is_active ? `/product/${r.child.slug || r.child.id}` : null,
      inStock: !!r.child?.is_active && Number(r.child.quantity) > 0,
      sold: !!r.child?.is_active && Number(r.child.quantity) <= 0,
    })),
    from: fromRow && (fromRow as any).is_active
      ? { name: (fromRow as any).name, sku: (fromRow as any).sku, href: `/product/${(fromRow as any).slug || (fromRow as any).id}` }
      : null,
  }
  const initialProduct = { ...product, images: storefrontImages(product.images as any[]).all, pieces }

  const jsonLd = await getProductJsonLd(id)

  const vehicle = [product.make, product.model, product.year].filter(Boolean).join(' ')
  const tyreSize = product.tyre_width && product.tyre_profile && product.tyre_rim
    ? `${product.tyre_width}/${product.tyre_profile}R${product.tyre_rim}` : ''

  // Breadcrumb trail — internal links up to the make/model (or tyre-size) hubs
  // plus BreadcrumbList schema. This is what turns each product page from a
  // sitemap-only orphan into a linked node Google considers worth indexing.
  const toSlug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')
  const tyreSizeSlug = tyreSize ? `${product.tyre_width}-${product.tyre_profile}-r${product.tyre_rim}` : ''
  const isTyre = !!tyreSize
  const crumbs: Array<{ name: string; href: string }> = [{ name: 'Home', href: '/' }]
  if (isTyre) {
    crumbs.push({ name: 'Tyres', href: '/tyres' })
    crumbs.push({ name: `${tyreSize} Tyres`, href: `/tyres/${tyreSizeSlug}` })
  } else if (product.make) {
    crumbs.push({ name: `${product.make} Parts`, href: `/${toSlug(product.make)}` })
    if (product.model) {
      crumbs.push({ name: `${product.model} Parts`, href: `/${toSlug(product.make)}/${toSlug(product.model)}` })
      // Its car + part-type page (2026-11-29) — /suzuki/wagon-r/front-bumper
      const part = partPageOf(product.name, product.category)
      if (part) crumbs.push({ name: `${product.model} ${part.label}`, href: `/${toSlug(product.make)}/${toSlug(product.model)}/${part.slug}` })
    }
  }
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      ...crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE_URL}${c.href === '/' ? '' : c.href}` })),
      { '@type': 'ListItem', position: crumbs.length + 1, name: product.name },
    ],
  }
  const vendorName = (product.vendor as any)?.name || ''
  const vendorLocation = (product.vendor as any)?.location || ''
  const copy = describeProduct(product as any, product.vendor as any)
  const specs: Array<[string, string]> = ([
    ['Part ID', product.sku],
    ['Condition', product.condition],
    ['Make', product.make],
    ['Model', [product.model, product.model_code ? `(${product.model_code})` : ''].filter(Boolean).join(' ')],
    ['Year', product.year],
    (product as any).side ? ['Side', (product as any).side] : null,
    (product as any).color ? ['Colour', (product as any).color] : null,
    (product as any).oem_code ? ['Part number', (product as any).oem_code] : null,
    ['Category', product.category],
    tyreSize ? ['Tyre size', tyreSize] : null,
    product.origin_country ? ['Origin', product.origin_country] : null,
    ['Availability', Number(product.quantity) > 0 ? `In stock (${product.quantity})` : 'Sold out'],
    vendorName ? ['Seller', [vendorName, vendorLocation].filter(Boolean).join(', ')] : null,
  ].filter(Boolean) as Array<[string, any]>).filter(([, v]) => v)

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
        />
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />

      {/* Breadcrumb trail — visible internal links to the hub pages */}
      <nav className="max-w-5xl mx-auto px-4 pt-4 text-xs text-slate-400" aria-label="Breadcrumb">
        {crumbs.map((c, i) => (
          <span key={c.href}>
            {i > 0 && <span className="mx-1">›</span>}
            <a href={c.href} className="hover:text-orange-500">{c.name}</a>
          </span>
        ))}
        <span className="mx-1">›</span>
        <span className="text-slate-600 font-semibold">{product.name}</span>
      </nav>

      <ProductDetailClient initial={{ product: initialProduct, related: related || [] }} />

      {/* Server-rendered part details — substantive, unique, crawlable content
          on every listing (Search Console flagged the client-rendered pages as
          thin). Real information for buyers, not filler. */}
      <section className="max-w-5xl mx-auto px-4 pb-10">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          <h2 className="text-lg font-black text-slate-900 mb-4">Part Details — {product.name}</h2>
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm mb-5">
            {specs.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">{label}</dt>
                <dd className="font-semibold text-slate-800 mt-0.5">{String(value)}</dd>
              </div>
            ))}
          </dl>
          {/* Written description (2026-10-25): facts on record + honest advice
              for the part type — src/lib/productDescription.ts */}
          {(product.vendor as any)?.slug && (
            <p className="text-sm text-slate-600 mb-5">
              Sold by <a href={`/shop/${(product.vendor as any).slug}`} className="font-bold text-orange-600 hover:text-orange-700">{vendorName}</a>
              {vendorLocation ? `, ${vendorLocation}` : ''} — see the shop&apos;s address, phone and everything else in stock.
            </p>
          )}
          <h3 className="text-base font-black text-slate-900 mb-2">About this part</h3>
          <div className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
            {copy.paragraphs.map((t, i) => <p key={i}>{t}</p>)}
          </div>
          {copy.damage && (
            <p className="mt-3 text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">⚠ Damage noted by the seller: {copy.damage}</p>
          )}
          {copy.checks.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-black text-slate-900 mb-1.5">Before you buy, check that</h3>
              <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
                {copy.checks.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            </div>
          )}
          {copy.sellerNotes && (
            <div className="mt-4">
              <h3 className="text-sm font-black text-slate-900 mb-1.5">Seller&apos;s notes</h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{copy.sellerNotes}</p>
            </div>
          )}
          {/* Hub links — flow link equity both ways between products and hubs */}
          <div className="flex flex-wrap gap-2 mt-4">
            {isTyre && (
              <a href={`/tyres/${tyreSizeSlug}`} className="text-xs font-bold text-orange-600 bg-orange-50 border border-orange-200 rounded-full px-3 py-1.5 hover:bg-orange-100">
                More {tyreSize} tyres →
              </a>
            )}
            {!isTyre && product.make && product.model && (
              <a href={`/${toSlug(product.make)}/${toSlug(product.model)}`} className="text-xs font-bold text-orange-600 bg-orange-50 border border-orange-200 rounded-full px-3 py-1.5 hover:bg-orange-100">
                More {product.make} {product.model} parts →
              </a>
            )}
            {!isTyre && product.make && (
              <a href={`/${toSlug(product.make)}`} className="text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-full px-3 py-1.5 hover:bg-slate-100">
                All {product.make} parts →
              </a>
            )}
            {isTyre && (
              <a href="/tyres" className="text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-full px-3 py-1.5 hover:bg-slate-100">
                All tyre sizes →
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Footer last — after the description (it used to close the client
          part above, so the description sat below it) */}
      <footer className="bg-slate-900 text-slate-400 text-xs py-6 text-center pb-24 md:pb-6">
        <p className="font-bold text-white text-sm mb-0.5">kuruma.lk</p>
        <p>Sri Lanka&apos;s Auto Parts Marketplace</p>
      </footer>
    </>
  )
}
