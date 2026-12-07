import { NextResponse } from 'next/server'
import { createServerSupabase } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAllRows } from '@/lib/fetchAll'
import { isTransientAuthError } from '@/lib/authTransient'

// GET — every storefront WhatsApp / Call tap for this shop in the last 365
// days, for the "Customers who contacted you" details page (owner,
// 2026-12-07; _shared/ContactTapsDetails.tsx). Called only when that page is
// opened — the dashboard card itself rides on /api/vendor/data. Both shops.
//
// The visitor hash never leaves the server: each tap carries `p`, a number
// that is the same for the same person on the same Colombo day, so the page
// can count people for any period without seeing the hash.
export async function GET() {
  const supabase = await createServerSupabase()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (!user) return isTransientAuthError(authErr)
    ? NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
    : NextResponse.json({ error: 'Not authenticated' }, { status: 401 })

  const admin = createAdminClient()
  const { data: ownVendor, error: vErr } = await admin.from('vendors').select('id').eq('user_id', user.id).eq('status', 'approved').maybeSingle()
  let vendor: { id: string } | null = ownVendor
  if (vErr) return NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
  if (!vendor) {
    const { data: staffLink, error: sErr } = await admin.from('vendor_staff').select('vendor:vendors(id)').eq('user_id', user.id).eq('active', true).maybeSingle()
    if (sErr) return NextResponse.json({ error: 'Connection problem — try again' }, { status: 503 })
    vendor = (staffLink as any)?.vendor || null
  }
  if (!vendor) return NextResponse.json({ error: 'No vendor found' }, { status: 403 })

  const since = new Date(Date.now() - 365 * 86400000).toISOString()
  let rows: any[]
  try {
    rows = await fetchAllRows((from, to) => (admin.from('contact_taps') as any)
      .select('id, kind, source, visitor, created_at, product_id, product:products(name, sku, slug, quantity, is_active)')
      .eq('vendor_id', vendor!.id).gte('created_at', since)
      .order('id').range(from, to))
  } catch (e: any) {
    console.error('contact-taps details:', e?.message || e)
    return NextResponse.json({ error: 'Could not load the taps — try again' }, { status: 503 })
  }

  const people = new Map<string, number>()
  const taps = rows
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((r, i) => {
      const day = new Date(r.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
      const key = r.visitor ? `${day}|${r.visitor}` : `x${i}`
      if (!people.has(key)) people.set(key, people.size)
      return {
        at: r.created_at, kind: r.kind, source: r.source, p: people.get(key)!,
        product: r.product_id ? {
          id: r.product_id,
          name: r.product?.name || 'A removed part', sku: r.product?.sku || '',
          slug: r.product?.slug || null, quantity: r.product?.quantity ?? null,
          live: !!r.product && r.product.is_active !== false,
        } : null,
      }
    })

  return NextResponse.json({ taps }, { headers: { 'Cache-Control': 'private, no-store' } })
}
