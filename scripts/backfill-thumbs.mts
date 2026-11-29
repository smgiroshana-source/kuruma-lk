// One-off (2026-11-26): make the storefront card thumbnail for every in-stock
// product's cover photo that doesn't have one yet. New uploads make their own
// (src/app/api/vendor/upload/route.ts); this catches the photos from before.
// Safe to run again — it skips any photo whose thumb already exists.
//
//   node --env-file=.env.local scripts/backfill-thumbs.mts            (dry run: counts only)
//   node --env-file=.env.local scripts/backfill-thumbs.mts --go       (make them)
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { storefrontImages } from '../src/lib/damage.ts'

const THUMB_SUFFIX = '.thumb.webp' // = src/lib/image.ts
const THUMB_PX = 480
const GO = process.argv.includes('--go')
const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const BUCKET = 'product-images'

const rows: any[] = []
for (let f = 0; ; f += 1000) {
  const { data, error } = await s.from('products')
    .select('id, images:product_images(url, sort_order, is_damage, damage_resolved_at)')
    .eq('is_active', true).gt('quantity', 0).range(f, f + 999)
  if (error) throw error
  rows.push(...data!)
  if (data!.length < 1000) break
}
const covers = rows.map(r => storefrontImages(r.images as any[]).cover?.url).filter(Boolean) as string[]
const paths = covers.map(u => u.match(/\/object\/public\/product-images\/(.+)$/)?.[1]).filter(Boolean) as string[]

// Which thumbs already exist — list each product folder once
const existing = new Set<string>()
const folders = [...new Set(paths.map(p => p.slice(0, p.lastIndexOf('/'))))]
for (let i = 0; i < folders.length; i += 20) {
  await Promise.all(folders.slice(i, i + 20).map(async dir => {
    const { data } = await s.storage.from(BUCKET).list(dir, { limit: 1000 })
    for (const o of data || []) if (o.name.endsWith(THUMB_SUFFIX)) existing.add(`${dir}/${o.name}`)
  }))
}
const todo = paths.filter(p => !existing.has(p + THUMB_SUFFIX))
console.log(`in-stock covers ${paths.length}, thumbs already ${paths.length - todo.length}, to make ${todo.length}`)
if (!GO) process.exit(0)

let done = 0, failed = 0, inBytes = 0, outBytes = 0
for (let i = 0; i < todo.length; i += 8) {
  await Promise.all(todo.slice(i, i + 8).map(async p => {
    try {
      const { data, error } = await s.storage.from(BUCKET).download(p)
      if (error || !data) throw error || new Error('no data')
      const src = Buffer.from(await data.arrayBuffer())
      const thumb = await sharp(src).rotate().resize(THUMB_PX, THUMB_PX, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer()
      const up = await s.storage.from(BUCKET).upload(p + THUMB_SUFFIX, thumb, { contentType: 'image/webp', upsert: true, cacheControl: '31536000' })
      if (up.error) throw up.error
      done++; inBytes += src.length; outBytes += thumb.length
    } catch (e: any) { failed++; console.log('FAILED', p, e?.message || e) }
  }))
  if ((i / 8) % 25 === 0) console.log(`${done + failed}/${todo.length}`)
}
console.log(`made ${done}, failed ${failed}; originals ${(inBytes / 1048576).toFixed(0)} MB → thumbs ${(outBytes / 1048576).toFixed(0)} MB (avg ${Math.round(outBytes / Math.max(done, 1) / 1024)} KB)`)
