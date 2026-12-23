import type { Metadata } from 'next'
import { toWhatsAppNumber } from '@/lib/constants'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAllRows } from '@/lib/fetchAll'
import { SITE_URL } from '@/lib/siteUrl'
import { hubSlug } from '@/lib/partPages'
import { hubRows } from '@/lib/hub'
import { hubDisplay } from '@/lib/hubSlug'
import { vehicleWord } from '@/lib/partLabels'
import { tyreLabel, tyreSizeOf, tyreSizeSlug } from '@/lib/tyreSizes'
import ContactBar from '@/components/store/ContactBar'
import PartCard from '@/components/store/PartCard'
import { GRID } from '@/components/store/grid'
import StoreShell, { H2, LinkGrid, PageTitle } from '@/components/store/StoreShell'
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
  const mine = (columns: string) => (admin.from('products') as any).select(columns)
    .eq('vendor_id', vendor.id).eq('is_active', true).gt('quantity', 0)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
  // Photos only for the parts shown; the rest of the stock is just counted
  const [products, { data: latest, error: failed }] = await Promise.all([
    fetchAllRows<any>((from, to) => mine('id, make, model, tyre_width, tyre_profile, tyre_rim').range(from, to)),
    mine('id, name, category, make, model, condition, price, show_price, slug, created_at, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, images:product_images(url, sort_order, is_damage, damage_resolved_at)').limit(120),
  ])
  if (failed) throw failed
  const pub = publicShop(vendor)
  const brand = pub.name !== vendor.name ? pub.name : titleCase(vendor.name)
  const also = shopLegalName(vendor)
  // "Depanama,Pannipitiya" → "Depanama, Pannipitiya"
  const tidy = (s: string | null) => (s || '').replace(/\s*,\s*/g, ', ').trim()
  return { vendor: { ...vendor, location: tidy(vendor.location), address: tidy(vendor.address) }, products, latest: hubRows(latest || []).slice(0, 30), brand, also, what: SELLS[vendor.slug] }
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
  const { vendor, products, latest, brand, also, what: known } = d
  const url = `${SITE_URL}/shop/${vendor.slug}`
  const what = known || sells(products)
  const wa = toWhatsAppNumber(vendor.whatsapp)
  const telHref = String(vendor.phone || '').replace(/[^\d+]/g, '')
  // The town once, though the record often has it in both fields
  const plain = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim()
  const address = plain(vendor.address).includes(plain(vendor.location)) ? vendor.address : [vendor.address, vendor.location].filter(Boolean).join(', ')
  const mapsQuery = [address, 'Sri Lanka'].filter(Boolean).join(', ')
  // The shop's own words, unless they only repeat the line under its name
  const said = plain(`${what} ${vendor.location}`).split(' ')
  const words = plain(vendor.description || '').split(' ').some(w => w && !said.includes(w)) ? vendor.description : ''

  // What they stock, linked to the pages for it. Grouped by address, so
  // "WAGON R" and "Wagon R" are one car.
  const links = (rows: { href: string; label: string }[]) => {
    const m = new Map<string, { href: string; label: string; count: number }>()
    for (const r of rows) { const x = m.get(r.href); if (x) x.count++; else m.set(r.href, { ...r, count: 1 }) }
    return [...m.values()].sort((a, b) => b.count - a.count)
  }
  const named = products.filter(p => hubSlug(p.make || '').length >= 2)
  const makes = links(named.map(p => ({ href: `/${hubSlug(p.make)}`, label: vehicleWord(p.make) }))).slice(0, 16)
  const cars = links(named.filter(p => hubSlug(p.model || '')).map(p => ({ href: `/${hubSlug(p.make)}/${hubSlug(p.model)}`, label: `${vehicleWord(p.make)} ${hubDisplay(hubSlug(p.model), p.model)}` }))).filter(c => c.count >= 3).slice(0, 24)
  const sizes = links(products.filter(p => p.tyre_width && p.tyre_profile && p.tyre_rim).map(p => ({ href: `/tyres/${tyreSizeSlug(tyreSizeOf(p))}`, label: tyreLabel(tyreSizeOf(p)) }))).slice(0, 32)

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

  const all = `/?shop=${vendor.slug}`, count = products.length.toLocaleString('en-US')
  const waHref = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(`Hi ${brand}, I found you on kuruma.lk.`)}` : ''

  return (
    <StoreShell jsonLd={[jsonLd, crumbsLd]} className="pb-[84px] md:pb-0" tap={{ 'data-tap-vendor': vendor.id, 'data-tap-source': 'shop' }}
      crumbs={[{ name: 'Home', href: '/' }, { name: 'Shops', href: '/?tab=shops' }, { name: brand, href: `/shop/${vendor.slug}` }]}>
      <div className="md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-12 md:items-start">
        <div>
          <PageTitle title={brand} sub={[what, vendor.location && `in ${vendor.location}`].filter(Boolean).join(' ')} />
          {also && <p className="mt-1 text-[#565C66]">{also}</p>}
          {words && <p className="mt-3.5 max-w-[66ch]">{words}</p>}
        </div>
        <div className="mt-5 md:mt-0 md:rounded-[24px] md:border md:border-[#E3E4E8] md:p-6">
          <dl>
            {address && <div className="flex justify-between gap-5 py-3 border-b border-[#E3E4E8]"><dt className="text-[#565C66]">Address</dt><dd className="text-right font-semibold">{address}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`} rel="nofollow noopener" target="_blank" className="block w-fit ml-auto pt-2 pb-1 underline underline-offset-[3px]">Open the map</a></dd></div>}
            {vendor.phone && <div className="flex justify-between gap-5 py-3 border-b border-[#E3E4E8]"><dt className="text-[#565C66]">Phone</dt><dd className="font-semibold"><a href={`tel:${telHref}`} className="py-2">{vendor.phone}</a></dd></div>}
            <div className="flex justify-between gap-5 py-3"><dt className="text-[#565C66]">In stock</dt><dd className="font-semibold">{count} parts</dd></div>
          </dl>
          <ContactBar phone={telHref} name={brand} waHref={waHref} ask="WhatsApp" className="md:pt-3" />
        </div>
      </div>

      {latest.length > 0 && (
        <section className="mt-9 md:mt-12">
          <div className="flex items-baseline justify-between gap-4"><h2 className={H2}>Just in</h2><a href={all} className="shrink-0 py-2 text-[14px] font-semibold underline underline-offset-[3px]">Search this shop</a></div>
          <div className={`mt-3 ${GRID}`}>{latest.map((p, i) => <PartCard key={p.id} part={p} eager={i < 4} />)}</div>
          {products.length > latest.length && <div className="mt-8 text-center"><a href={all} className="inline-grid place-items-center h-12 px-6 rounded-full bg-[#0F1115] text-white font-semibold">See all {count} parts</a></div>}
        </section>
      )}
      <LinkGrid title="Parts by car" links={cars} />
      <LinkGrid title="Tyre sizes" links={sizes} />
      {makes.length > 1 && <LinkGrid title="Makes and brands" links={makes} />}
    </StoreShell>
  )
}
