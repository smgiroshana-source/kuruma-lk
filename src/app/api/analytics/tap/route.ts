// ── A storefront visitor tapped WhatsApp or Call — 2026-12-07 ───────────────
// Sent by ContactTapTracker (navigator.sendBeacon) and counted on the shop's
// dashboard (/api/vendor/data → contactTaps). Public and anonymous, so it is
// left out of the middleware matcher like /api/store. Always answers 204: a
// tap must never wait on or fail because of counting.
import { NextRequest } from 'next/server'
import { createHash } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KINDS = new Set(['whatsapp', 'call'])
const SOURCES = new Set(['product', 'shop', 'home', 'cart'])
const done = () => new Response(null, { status: 204 })

export async function POST(req: NextRequest) {
  try {
    const b = JSON.parse(await req.text() || '{}')
    const vendorId = String(b.v || ''), productId = b.p ? String(b.p) : null
    const kind = String(b.k || ''), source = String(b.s || '')
    if (!UUID.test(vendorId) || (productId && !UUID.test(productId)) || !KINDS.has(kind) || !SOURCES.has(source)) return done()

    const admin = createAdminClient()
    // The part must belong to that shop; a shop-only tap needs the shop to exist
    const { data: ok } = productId
      ? await admin.from('products').select('id').eq('id', productId).eq('vendor_id', vendorId).maybeSingle()
      : await admin.from('vendors').select('id').eq('id', vendorId).maybeSingle()
    if (!ok) return done()

    // One-way, changes daily: counts people, never identifies one
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    const visitor = createHash('sha256').update(`${ip}|${req.headers.get('user-agent') || ''}|${day}`).digest('hex').slice(0, 16)

    await admin.from('contact_taps').insert({ vendor_id: vendorId, product_id: productId, kind, source, visitor })
  } catch { /* counting is best-effort */ }
  return done()
}
