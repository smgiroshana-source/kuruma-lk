import { storefrontImages } from '@/lib/damage'
import { publicShop, withPublicShops } from '@/lib/shopName'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'edge'

export async function GET() {
  const admin = createAdminClient()

  // Load all products but only with primary image (sort_order = 0) for speed
  const [productsRes, vendorsRes, synonymsRes] = await Promise.all([
    admin
      .from('products')
      .select('id, name, sku, category, make, model, condition, price, show_price, quantity, vendor_id, created_at, slug, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, vendor:vendors(id, name, slug, phone, whatsapp), images:product_images(url, sort_order, is_damage, damage_resolved_at)')
      .eq('is_active', true)
      .gt('quantity', 0)
      .order('created_at', { ascending: false })
      .limit(10000),
    admin
      .from('vendors')
      // Was '*': that shipped user_id (the auth account id) and every other
      // column to the public. The storefront needs the shop card, nothing else.
      .select('id, name, slug, phone, whatsapp, location, address, description, logo_url, rating, review_count')
      .eq('status', 'approved')
      .order('name'),
    admin
      .from('search_synonyms')
      .select('keywords'),
  ])

  // Strip to only primary image per product to reduce payload size
  const products = withPublicShops(productsRes.data || []).map(p => ({
    ...p,
    // Cover = the product's own photo, never a damage photo; damage_photos
    // drives the card's "Damage photos" tag (2026-10-01)
    images: storefrontImages(p.images).cover ? [storefrontImages(p.images).cover] : [],
    ...(storefrontImages(p.images).damage.length ? { damage_photos: storefrontImages(p.images).damage.length } : {}),
  }))

  const response = NextResponse.json({
    products,
    vendors: (vendorsRes.data || []).map(publicShop),
    synonyms: (synonymsRes.data || []).map(s => s.keywords),
  })

  // CDN cache: 15 minutes fresh, then served stale while one refresh runs.
  // It never actually cached until 2026-11-26 — the middleware overwrote this
  // header with no-store (it no longer runs on this route).
  response.headers.set('Cache-Control', 's-maxage=900, stale-while-revalidate=3600')

  return response
}
