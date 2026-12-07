import type { Metadata } from 'next'
import { toWhatsAppNumber } from '@/lib/constants'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAllRows } from '@/lib/fetchAll'
import { storefrontImages } from '@/lib/damage'
import CardImg from '@/components/CardImg'
import { safeJsonLd } from '@/lib/security'
import { SITE_URL } from '@/lib/siteUrl'
import { hubSlug } from '@/lib/partPages'
import { publicShop, shopLegalName } from '@/lib/shopName'

// Shop pages — /shop/wheel-mart, /shop/sakura-auto-parts (2026-11-29).
// Search Console: "wheel mart thalawathugoda" (pos 8) and "mac force
// thalawathugoda" (pos 10) found no page to show, and "sakura auto parts" got
// 2 clicks from 134 impressions. One page per approved shop: who, where, how to
// reach them, what they stock, with LocalBusiness data for Google.
export const revalidate = 86400
export async function generateStaticParams() { return [] }

type Props = { params: Promise<{ slug: string }> }

// What a shop sells, when its stock mix would say otherwise (the trading name
// itself comes from src/lib/shopName.ts, shared with the whole storefront)
const SELLS: Record<string, string> = { 'wheel-mart': 'Tyres & Spare Parts' }

const load = cache(async (slug: string) => {
  const admin = createAdminClient()
  const { data: vendor, error } = await admin.from('vendors')
    .select('id, name, slug, phone, whatsapp, location, address, description, logo_url')
    .eq('slug', slug).eq('status', 'approved').maybeSingle()
  if (error) throw error
  if (!vendor) return null
  const products: any[] = await fetchAllRows((from, to) => (admin.from('products') as any)
    .select('id, name, slug, make, model, condition, created_at, tyre_width, tyre_profile, tyre_rim, images:product_images(url, sort_order, is_damage, damage_resolved_at)')
    .eq('vendor_id', vendor.id).eq('is_active', true).gt('quantity', 0)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(from, to))
  const pub = publicShop(vendor)
  const brand = pub.name !== vendor.name ? pub.name : titleCase(vendor.name)
  const also = shopLegalName(vendor)
  // "Depanama,Pannipitiya" → "Depanama, Pannipitiya"
  const tidy = (s: string | null) => (s || '').replace(/\s*,\s*/g, ', ').trim()
  return { vendor: { ...vendor, location: tidy(vendor.location), address: tidy(vendor.address) }, products, brand, also, what: SELLS[vendor.slug] }
})

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\(Pvt\)/i, '(Pvt)')

function sells(products: any[]) {
  const tyres = products.filter(p => p.tyre_width && p.tyre_profile && p.tyre_rim).length
  if (tyres > products.length / 2) return 'Tyres & Spare Parts'
  if (tyres > 0) return 'Spare Parts & Tyres'
  return 'Auto Spare Parts'
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const d = await load(slug)
  if (!d) return { title: 'Shop Not Found', robots: { index: false, follow: false } }
  const { vendor, products, brand, also, what: known } = d
  const place = vendor.location || ''
  const title = `${brand}${place ? ' ' + place : ''} — ${known || sells(products)}`
  const description =
    `${brand}${also ? ` (${also})` : ''}${place ? `, ${place}` : ''}: ${products.length.toLocaleString()} parts in stock on kuruma.lk. ` +
    `${vendor.address ? vendor.address + '. ' : ''}Call ${vendor.phone || ''} or WhatsApp for today's price.`
  const url = `${SITE_URL}/shop/${vendor.slug}`
  return {
    title, description,
    openGraph: { title: `${title} | kuruma.lk`, description, url, siteName: 'kuruma.lk', type: 'website', locale: 'en_LK' },
    alternates: { canonical: url },
  }
}

export default async function ShopPage({ params }: Props) {
  const { slug } = await params
  const d = await load(slug)
  if (!d) notFound()
  const { vendor, products, brand, also, what: known } = d
  const url = `${SITE_URL}/shop/${vendor.slug}`
  const what = known || sells(products)
  const wa = toWhatsAppNumber(vendor.whatsapp)
  const telHref = String(vendor.phone || '').replace(/[^\d+]/g, '')
  const mapsQuery = [vendor.address, vendor.location, 'Sri Lanka'].filter(Boolean).join(', ')

  // What they stock: makes and models with links to the hubs, tyre sizes
  const count = (keys: string[]) => {
    const m = new Map<string, number>()
    for (const k of keys) if (k) m.set(k, (m.get(k) || 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }
  const makes = count(products.map(p => (p.make || '').trim())).filter(([k]) => hubSlug(k).length >= 2).slice(0, 12)
  const models = count(products.filter(p => p.make && p.model).map(p => `${p.make.trim()}|${p.model.trim()}`)).filter(([, c]) => c >= 3).slice(0, 24)
  const sizes = count(products.filter(p => p.tyre_width && p.tyre_profile && p.tyre_rim).map(p => `${p.tyre_width}/${p.tyre_profile}R${p.tyre_rim}`)).slice(0, 30)
  const newest = products.slice(0, 48)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'AutoPartsStore',
    name: brand,
    ...(also ? { alternateName: also } : {}),
    url,
    ...(vendor.phone ? { telephone: vendor.phone } : {}),
    ...(vendor.logo_url ? { logo: vendor.logo_url, image: vendor.logo_url } : {}),
    ...(vendor.description ? { description: vendor.description } : {}),
    address: {
      '@type': 'PostalAddress',
      ...(vendor.address ? { streetAddress: vendor.address } : {}),
      ...(vendor.location ? { addressLocality: vendor.location } : {}),
      addressCountry: 'LK',
    },
  }
  const crumbsLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: brand, item: url },
    ],
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(crumbsLd) }} />
      <div className="min-h-screen bg-[#fafafa]">
        <header className="bg-white border-b border-[#eee]">
          <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
            <a href="/" className="text-xl font-black"><span className="text-[#ff6b35]">kuruma</span><span className="text-[#333]">.lk</span></a>
            <a href="/" className="text-sm font-semibold text-[#666] hover:text-[#ff6b35]">All parts</a>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 py-5">
          <nav className="text-xs text-[#aaa] mb-2" aria-label="Breadcrumb">
            <a href="/" className="hover:text-[#ff6b35]">Home</a><span className="mx-1.5">›</span>
            <span className="text-[#555] font-semibold">{brand}</span>
          </nav>

          {/* data-tap-*: WhatsApp / Call taps counted for the shop (ContactTapTracker) */}
          <section className="bg-white border border-[#eee] rounded-2xl p-5 sm:p-6" data-tap-vendor={vendor.id} data-tap-source="shop">
            <h1 className="text-2xl sm:text-3xl font-black text-[#111] leading-tight">
              {brand}{vendor.location ? <span className="text-[#888] font-bold"> · {vendor.location}</span> : null}
            </h1>
            <p className="text-sm font-bold text-[#ff6b35] mt-1">{what}{also ? <span className="text-[#888] font-semibold"> · {also}</span> : null}</p>
            {vendor.description && <p className="text-sm text-[#555] mt-3 max-w-2xl">{vendor.description}</p>}

            <dl className="grid sm:grid-cols-3 gap-4 mt-5 text-sm">
              <div>
                <dt className="text-[11px] font-bold text-[#aaa] uppercase tracking-wide">Address</dt>
                <dd className="font-semibold text-[#333] mt-0.5">{[vendor.address, vendor.location].filter(Boolean).join(', ') || '—'}</dd>
                {mapsQuery && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`} className="text-xs font-bold text-[#ff6b35]" rel="nofollow noopener" target="_blank">Open in Google Maps →</a>}
              </div>
              {vendor.phone && (
                <div>
                  <dt className="text-[11px] font-bold text-[#aaa] uppercase tracking-wide">Phone</dt>
                  <dd className="mt-0.5"><a href={`tel:${telHref}`} className="font-semibold text-[#333] hover:text-[#ff6b35]">{vendor.phone}</a></dd>
                </div>
              )}
              <div>
                <dt className="text-[11px] font-bold text-[#aaa] uppercase tracking-wide">In stock</dt>
                <dd className="font-semibold text-[#333] mt-0.5">{products.length.toLocaleString()} parts on kuruma.lk</dd>
              </div>
            </dl>

            {wa && (
              <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hi ${brand}, I found you on kuruma.lk.`)}`} rel="nofollow noopener" target="_blank"
                className="inline-block mt-5 bg-[#25d366] hover:bg-[#1ebe5b] text-white font-black text-sm px-5 py-3 rounded-xl">
                WhatsApp {brand}
              </a>
            )}
          </section>

          {(makes.length > 0 || sizes.length > 0) && (
            <section className="bg-white border border-[#eee] rounded-2xl p-5 sm:p-6 mt-4">
              {sizes.length > 0 && (<>
                <h2 className="text-base font-black text-[#222] mb-2">Tyre sizes in stock at {brand}</h2>
                <div className="flex flex-wrap gap-2 mb-4">
                  {sizes.map(([s, c]) => (
                    <a key={s} href={`/tyres/${s.replace('/', '-').replace('R', '-r')}`} className="text-xs font-semibold text-[#444] bg-[#f5f5f5] hover:bg-[#ffe9df] hover:text-[#ff6b35] border border-[#eee] rounded-full px-3 py-1.5">
                      {s} <span className="text-[#aaa] font-normal">({c})</span>
                    </a>
                  ))}
                </div>
              </>)}
              {models.length > 0 && (<>
                <h2 className="text-base font-black text-[#222] mb-2">Spare parts by car at {brand}</h2>
                <div className="flex flex-wrap gap-2 mb-4">
                  {models.map(([k, c]) => { const [mk, md] = k.split('|'); return (
                    <a key={k} href={`/${hubSlug(mk)}/${hubSlug(md)}`} className="text-xs font-semibold text-[#444] bg-[#f5f5f5] hover:bg-[#ffe9df] hover:text-[#ff6b35] border border-[#eee] rounded-full px-3 py-1.5">
                      {titleCase(mk)} {titleCase(md)} <span className="text-[#aaa] font-normal">({c})</span>
                    </a>
                  ) })}
                </div>
              </>)}
              {makes.length > 1 && (<>
                <h3 className="text-sm font-bold text-[#333] mb-2">Makes</h3>
                <div className="flex flex-wrap gap-2">
                  {makes.map(([k, c]) => (
                    <a key={k} href={`/${hubSlug(k)}`} className="text-xs font-semibold text-[#444] bg-[#f5f5f5] hover:bg-[#ffe9df] hover:text-[#ff6b35] border border-[#eee] rounded-full px-3 py-1.5">
                      {titleCase(k)} <span className="text-[#aaa] font-normal">({c})</span>
                    </a>
                  ))}
                </div>
              </>)}
            </section>
          )}

          {newest.length > 0 && (
            <section className="mt-4">
              <h2 className="text-base font-black text-[#222] mb-3">Newest at {brand}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                {newest.map(p => {
                  const cover = storefrontImages(p.images).cover
                  return (
                    <a key={p.id} href={`/product/${p.slug || p.id}`} className="bg-white border border-[#eee] rounded-xl overflow-hidden hover:border-[#ff6b35]">
                      <div className="aspect-square bg-[#f5f5f5]">
                        {cover && <CardImg url={cover.url} alt={p.name} className="w-full h-full object-cover" />}
                      </div>
                      <p className="p-2 text-[11px] font-bold text-[#333] line-clamp-2 leading-tight">{p.name}</p>
                    </a>
                  )
                })}
              </div>
            </section>
          )}
        </main>
      </div>
    </>
  )
}
