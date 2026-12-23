import { storefrontImages } from '@/lib/damage'
import { withPublicShops } from '@/lib/shopName'
import type { Metadata } from 'next'
import { safeJsonLd } from '@/lib/security'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { isUUID } from '@/lib/slug'
import { cache } from 'react'
import PartGallery from './PartGallery'
import CopyId from './CopyId'
import CardImg from '@/components/CardImg'
import ProductThumb from '@/components/ProductThumb'
import { showsThumb } from '@/lib/showsThumb'
import Icon from '@/components/store/icons'
import PartCard from '@/components/store/PartCard'
import { StoreFooter, StoreHeader } from '@/components/store/StoreChrome'
import { storeFont } from '@/lib/storeFont'
import BackButton from '@/components/store/BackButton'
import PhoneBar from '@/components/store/PhoneBar'
import ReadMore from '@/components/store/ReadMore'
import { conditionLabel, manyOf, partSide, sideClash, vehicleWord, priceLabel, shortShop } from '@/lib/partLabels'
import { relatedParts, type RelatedParts } from '@/lib/relatedParts'
import { toWhatsAppNumber } from '@/lib/constants'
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

  // What to offer next (src/lib/relatedParts.ts). If the lookup fails, the
  // page still shows the part.
  let related: RelatedParts = { twin: null, same: [], car: [] }
  try { related = await relatedParts(admin, product) } catch (e) { console.error('related parts', e) }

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

  const jsonLd = await getProductJsonLd(id)

  const tyreSize = product.tyre_width && product.tyre_profile && product.tyre_rim
    ? `${product.tyre_width}/${product.tyre_profile}R${product.tyre_rim}` : ''

  // Breadcrumb trail — internal links up to the make/model (or tyre-size) hubs
  // plus BreadcrumbList schema. This is what turns each product page from a
  // sitemap-only orphan into a linked node Google considers worth indexing.
  const toSlug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')
  const tyreSizeSlug = tyreSize ? `${product.tyre_width}-${product.tyre_profile}-r${product.tyre_rim}` : ''
  const isTyre = !!tyreSize
  const make = vehicleWord(product.make, product.name), model = vehicleWord(product.model, product.name)
  const kindLabel = isTyre ? '' : partPageOf(product.name, product.category)?.label || ''   // "Headlight"
  const crumbs: Array<{ name: string; href: string }> = [{ name: 'Home', href: '/' }]
  if (isTyre) {
    crumbs.push({ name: 'Tyres', href: '/tyres' })
    crumbs.push({ name: `${tyreSize} Tyres`, href: `/tyres/${tyreSizeSlug}` })
  } else if (product.make) {
    crumbs.push({ name: `${make} Parts`, href: `/${toSlug(product.make)}` })
    if (product.model) {
      crumbs.push({ name: `${model} Parts`, href: `/${toSlug(product.make)}/${toSlug(product.model)}` })
      // Its car + part-type page (2026-11-29) — /suzuki/wagon-r/front-bumper
      const part = partPageOf(product.name, product.category)
      if (part) crumbs.push({ name: `${model} ${part.label}`, href: `/${toSlug(product.make)}/${toSlug(product.model)}/${part.slug}` })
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
  const vendor = product.vendor as any
  const copy = describeProduct(product as any, vendor)
  const photos = storefrontImages(product.images as any[]).all
  const price = priceLabel(product)
  const condition = conditionLabel(product.condition)
  const side = partSide(product.name, product.side)
  const sideText = side === 'left' ? 'Left side' : side === 'right' ? 'Right side' : ''
  const url = `${SITE_URL}/product/${product.slug || product.id}`
  const qty = Number(product.quantity) || 0
  const car = [make, model].filter(Boolean).join(' ')

  // Each fact once: the part ID, condition, side and stock are above the
  // details already, so only the condition and side are repeated here.
  const details: Array<[string, any]> = ([
    // `make` holds the brand on a tyre; a wheel for a car has a model too
    [isTyre && !product.model ? 'Brand' : 'Fits', car],
    ['Model code', copy.code],
    ['Year', product.year],
    ['Tyre size', tyreSize],
    ['Side', sideText || (sideClash(product.name, product.side) ? 'Ask the shop' : product.side)],
    ['Colour', product.color],
    ['Part number', product.oem_code],
    ['Condition', condition],
    ['Made in', product.origin_country],
    ['Category', product.category],
  ] as Array<[string, any]>).filter(([, v]) => v)

  // Everything the shop needs to answer, already typed
  const wa = toWhatsAppNumber(vendor?.whatsapp || vendor?.phone)
  const waHref = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(
    `Hi, is this still available?\n\n*${product.name}*\nPart ID ${product.sku}\n${price ? `Listed at ${price}\n` : ''}${url}${price ? '' : `\n\nWhat is today's price?`}`)}` : ''

  const h2 = 'text-[19px] md:text-[21px] font-bold tracking-[-0.035em] mt-8 mb-2.5'
  const row = (title: string, items: any[], href?: string) => items.length > 0 && (
    <section className="px-5 md:px-0">
      <div className="flex items-baseline justify-between gap-4 mt-9 mb-3">
        <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em]">{title}</h2>
        {href && <a href={href} className="shrink-0 py-2 text-[14px] font-semibold underline underline-offset-[3px]">See all</a>}
      </div>
      <div className="flex gap-3 md:gap-[18px] overflow-x-auto snap-x scrollbar-none -mx-5 px-5 scroll-px-5 md:mx-0 md:px-0 md:scroll-px-0 pb-2">
        {items.map(p => <div key={p.id} className="shrink-0 w-[156px] md:w-[200px] snap-start"><PartCard part={p} /></div>)}
      </div>
    </section>
  )
  const hub = crumbs[crumbs.length - 1].href

  return (
    // data-tap-*: WhatsApp / Call taps counted for the shop (ContactTapTracker)
    <div className={`${storeFont.className} bg-white text-[#0F1115] text-[15px] leading-[1.45] tracking-[-0.01em] ${price ? 'pb-[116px]' : 'pb-[84px]'} md:pb-0`}
      data-tap-vendor={vendor?.id || undefined} data-tap-product={product.id} data-tap-source="product">
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />

      <StoreHeader className="hidden md:block" />
      <PhoneBar />

      <main className="max-w-[1240px] mx-auto md:px-6 md:pt-3 pb-12">
        <div className="md:grid md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:gap-10 lg:gap-12 md:items-start">
          <PartGallery part={{ id: product.id, name: product.name, url }} photos={photos.map((p: any) => ({ id: p.id, url: p.url, is_damage: p.is_damage }))} damageText={copy.damage || ''}>
            {showsThumb(product)
              ? <ProductThumb product={product} variant="card" className="w-full aspect-square md:aspect-[4/3]" />
              : <div className="aspect-[4/3] max-h-[60vh] md:max-h-none w-full grid place-content-center justify-items-center gap-2 text-[#565C66]">
                  <Icon name="photo" size={40} /><p>No photo yet. Ask the shop to send one.</p>
                </div>}
          </PartGallery>

          <div className="px-5 md:px-0 pt-[18px] md:pt-0">
            <ul className="flex flex-wrap gap-1.5 text-[13px] font-semibold">
              {condition && <li className={`rounded-full px-3 py-1 ${condition === 'Damaged' ? 'bg-[#FFD84D]' : 'bg-[#F4F4F5]'}`}>{condition}</li>}
              {sideText && <li className="rounded-full px-3 py-1 bg-[#F4F4F5]">{sideText}</li>}
              <li className="rounded-full px-3 py-1 bg-[#F4F4F5]">{qty > 0 ? `${qty.toLocaleString()} in stock` : 'Sold out'}</li>
            </ul>
            <h1 className="mt-3 text-[25px] md:text-[34px] leading-[1.14] font-bold tracking-[-0.037em] [overflow-wrap:anywhere]">{product.name}</h1>
            <p className="mt-1 flex items-center text-[#565C66]">Part ID {product.sku}<CopyId id={String(product.sku)} /></p>

            {copy.damage && (
              <p className="mt-1 mb-3 flex gap-2.5 rounded-[16px] bg-[#FFF4CC] px-4 py-3"><Icon name="alert" className="mt-px" /><span><strong className="font-semibold">Damage noted by the shop:</strong> {copy.damage}</span></p>
            )}

            {/* Pieces taken off this part / the part this came off (2026-12-05) */}
            {pieces.removed.length > 0 && (
              <div className="mt-1 mb-3 rounded-[16px] bg-[#FFF4CC] px-4 py-3.5">
                <h2 className="flex gap-2.5 font-semibold"><Icon name="alert" className="mt-px" />Not included: already taken off this part</h2>
                <p className="mt-1 text-[14px]">Some photos may be from before these pieces were removed.</p>
                <ul className="mt-2 space-y-1.5">
                  {pieces.removed.map((r, i) => (
                    <li key={i}>
                      {r.href ? <a href={r.href} className="font-semibold underline underline-offset-[3px]">{r.name}</a> : <span className="font-semibold">{r.name}</span>}
                      {r.quantity > 1 && ` ×${r.quantity}`}
                      {(r.sku || r.inStock || r.sold) && <span className="block text-[13px] text-[#565C66]">{[r.sku && `Part ID ${r.sku}`, r.inStock ? 'in stock, sold separately' : r.sold ? 'sold' : ''].filter(Boolean).join(', ')}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {pieces.from && (
              <p className="mt-1 mb-3 rounded-[16px] bg-[#F4F4F5] px-4 py-3">Taken off <a href={pieces.from.href} className="font-semibold underline underline-offset-[3px]">{pieces.from.name}</a>, part ID {pieces.from.sku}</p>
            )}

            {related.twin && side && (
              <a href={`/product/${related.twin.slug || related.twin.id}`} className="mt-1 flex items-center gap-3 rounded-[18px] bg-[#F4F4F5] p-2.5 pr-4 hover:bg-[#ECEDEF]">
                {storefrontImages(related.twin.images).cover && <CardImg url={storefrontImages(related.twin.images).cover!.url} alt="" className="w-14 h-14 rounded-[12px] object-cover shrink-0" />}
                <span className="flex-1 min-w-0 pl-0.5"><strong className="block font-semibold">{side === 'left' ? 'Right' : 'Left'} side is in stock too</strong>
                  <span className="block text-[13px] text-[#565C66]">{[`Part ID ${related.twin.sku}`, conditionLabel(related.twin.condition) !== condition ? conditionLabel(related.twin.condition) : '', related.twin.vendor_id !== product.vendor_id ? shortShop(related.twin.vendor?.name) : ''].filter(Boolean).join(', ')}</span></span>
                <Icon name="next" size={18} />
              </a>
            )}

            {/* Always in reach on a phone; under the name on a computer */}
            <div className="fixed md:static inset-x-0 bottom-0 z-20 flex flex-wrap items-center gap-2 md:gap-2.5 bg-white border-t md:border-0 border-[#E3E4E8] px-4 md:px-0 pt-[11px] md:pt-5 pb-[max(14px,env(safe-area-inset-bottom))] md:pb-1">
              {/* A price gets its own line; without one the phone's bar is all buttons */}
              <p className={`w-full ${price ? 'max-md:flex max-md:items-baseline max-md:gap-2' : 'max-md:hidden'}`}><span className="md:block text-[13px] text-[#565C66]">Price</span><strong className="md:block text-[17px] md:text-[23px] leading-[1.2] font-bold tracking-[-0.025em]">{price || 'Ask the shop'}</strong></p>
              {/* Back under the thumb as well as at the top (owner, 2026-12-23) */}
              <BackButton className="md:hidden grid place-items-center w-[52px] h-[52px] rounded-full border border-[#CFD1D7] active:bg-[#F4F4F5] shrink-0" />
              {vendor?.phone && <a href={`tel:${vendor.phone}`} aria-label={`Call ${vendor.name}`} className="flex items-center justify-center gap-1.5 w-[52px] min-[350px]:w-[84px] h-[52px] md:w-14 md:h-14 rounded-full border border-[#CFD1D7] hover:bg-[#F4F4F5] text-[15px] font-bold shrink-0"><Icon name="phone" size={20} /><span className="max-[349px]:hidden md:hidden">Call</span></a>}
              {waHref && <a href={waHref} target="_blank" rel="nofollow noopener" className="flex items-center justify-center gap-1.5 md:gap-2 h-[52px] md:h-14 px-2.5 md:px-[22px] flex-1 min-w-0 whitespace-nowrap rounded-full bg-[#0B7D42] hover:bg-[#096A38] text-white text-[15px] md:text-[16px] font-bold"><Icon name="chat" className="max-[374px]:hidden" /><span className="md:hidden">{price ? 'WhatsApp' : 'Ask on WhatsApp'}</span><span className="max-md:hidden">WhatsApp</span></a>}
            </div>

            {copy.sellerNotes && (<><h2 className={h2}>From the shop</h2><p className="whitespace-pre-line max-w-[66ch] [overflow-wrap:anywhere]">{copy.sellerNotes}</p></>)}

            {copy.checks.length > 0 && (<>
              <h2 className={h2}>Check before you buy</h2>
              <ul>{copy.checks.map((c, i) => <li key={i} className="flex gap-2.5 py-1.5"><Icon name="tick" className="mt-px" /><span className="min-w-0">{c}</span></li>)}</ul>
            </>)}

            <h2 className={h2}>Details</h2>
            <dl>
              {details.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-5 py-3 border-b border-[#E3E4E8] last:border-0"><dt className="text-[#565C66] shrink-0">{k}</dt><dd className="font-semibold text-right min-w-0 [overflow-wrap:anywhere]">{String(v)}</dd></div>
              ))}
            </dl>

            {/* Written from the facts on record (src/lib/productDescription.ts) */}
            <h2 className={h2}>About this part</h2>
            <ReadMore><div className="space-y-2.5 max-w-[66ch] text-[#33373E]">{copy.paragraphs.map((t, i) => <p key={i}>{t}</p>)}</div></ReadMore>

            {vendor && (
              <a href={vendor.slug ? `/shop/${vendor.slug}` : '/?tab=shops'} className="mt-7 flex items-center gap-3 border-y border-[#E3E4E8] py-4 hover:bg-[#FAFAFA]">
                <span aria-hidden="true" className="grid place-items-center w-[46px] h-[46px] rounded-full bg-[#0F1115] text-white text-[18px] font-bold shrink-0">{String(vendor.name || '?').charAt(0)}</span>
                <span className="flex-1 min-w-0"><strong className="block font-semibold">{vendor.name}</strong><span className="block text-[13px] text-[#565C66]">{vendor.location ? `${vendor.location}. ` : ''}Address and all their parts</span></span>
                <Icon name="next" size={18} />
              </a>
            )}
          </div>
        </div>

        {row(kindLabel ? `More ${model || make} ${manyOf(kindLabel)}` : isTyre && !product.model ? `More ${tyreSize} tyres` : 'More in this size', related.same, kindLabel || isTyre ? hub : undefined)}
        {row(`More for ${model || make}`, related.car, product.make && product.model ? `/${toSlug(product.make)}/${toSlug(product.model)}` : product.make ? `/${toSlug(product.make)}` : undefined)}

        {/* Links up to the car, make and tyre-size pages, for people and Google */}
        <nav aria-label="Breadcrumb" className="px-5 md:px-0 mt-8 text-[14px] text-[#565C66]">
          <ol className="flex flex-wrap items-center gap-x-1.5">
            {crumbs.map(c => <li key={c.href} className="flex items-center gap-1.5"><a href={c.href} className="py-2 hover:underline underline-offset-[3px]">{c.name}</a><Icon name="next" size={12} /></li>)}
            <li aria-current="page" className="py-2 text-[#0F1115] font-medium">{product.name}</li>
          </ol>
        </nav>
      </main>

      <StoreFooter />
    </div>
  )
}
