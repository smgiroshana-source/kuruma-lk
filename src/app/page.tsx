import { storefrontImages } from '@/lib/damage'
import { publicShop } from '@/lib/shopName'
import { createAdminClient } from '@/lib/supabase/admin'
import HomePage from './HomeClient'

export const revalidate = 3600 // ISR: regenerate every 1 hour (was 60s — caused 305K ISR writes)

async function getStoreData() {
  const admin = createAdminClient()

  const [productsRes, vendorsRes, synonymsRes] = await Promise.all([
    admin
      .from('products')
      .select('id, name, sku, category, make, model, condition, price, show_price, vendor_id, created_at, slug, product_type, tyre_width, tyre_profile, tyre_rim, origin_country, images:product_images(url, sort_order, is_damage, damage_resolved_at)')
      .eq('is_active', true)
      .gt('quantity', 0)
      .order('created_at', { ascending: false })
      // The newest 300 — what a visitor scrolls through before searching. The
      // rest arrive from /api/store only when needed (HomeClient). Was 2,000:
      // 2 MB of HTML per visit, almost all of it never shown.
      .limit(300),
    admin
      .from('vendors')
      // Was '*': every visitor's HTML carried each shop's user_id (its login
      // account id), status and timestamps (security check 2026-11-04). Same
      // shop-card columns as /api/store.
      .select('id, name, slug, phone, whatsapp, location, address')
      .eq('status', 'approved')
      .order('name'),
    admin
      .from('search_synonyms')
      .select('keywords'),
  ])
  // A failed read must not be cached for an hour as "no parts": throwing keeps
  // the last good page.
  if (productsRes.error || vendorsRes.error) throw productsRes.error || vendorsRes.error

  // How many parts each shop has in stock (counts only, no rows)
  const counts = await Promise.all((vendorsRes.data || []).map(v =>
    admin.from('products').select('id', { count: 'exact', head: true }).eq('is_active', true).gt('quantity', 0).eq('vendor_id', v.id)))

  return {
    // Cover = the product's own photo, never a damage photo (2026-10-01).
    // Empty fields are left out: 300 rows of them are a third of the page.
    products: (productsRes.data || []).map(({ images, ...p }) => {
      const cover = storefrontImages(images).cover
      return Object.fromEntries(Object.entries({ ...p, images: cover ? [{ url: cover.url }] : null }).filter(([, v]) => v !== null && v !== '')) as any
    }),
    shops: (vendorsRes.data || []).map((v, i) => ({ ...publicShop(v), parts: counts[i].count || 0 })).sort((a, b) => b.parts - a.parts),
    synonyms: (synonymsRes.data || []).map((s: any) => s.keywords as string[]),
  }
}

export default async function Page() {
  const { products, shops, synonyms } = await getStoreData()
  return <HomePage initialProducts={products} shops={shops} synonyms={synonyms} />
}
