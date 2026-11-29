/**
 * Image URL helpers.
 *
 * Images are now resized to max 1200px at upload time (see /api/vendor/upload),
 * so we no longer need Supabase Storage Image Transformations (which cost $5/1000).
 * These functions return the original URL unchanged and are kept for compatibility.
 */

// ── Card thumbnails (2026-11-26) ─────────────────────────────────────────────
// Product grids showed the full 1200px photo (~115 KB) in a ~200px card. Every
// upload now also stores a 480px WebP beside the original at `<original>.thumb.webp`
// (~20 KB), and scripts/backfill-thumbs.mjs made them for existing covers.
// A card asks for the thumb; if it is missing (an old photo later made the
// cover) imgFallback swaps in the original, so nothing ever shows blank.
export const THUMB_SUFFIX = '.thumb.webp'
export const THUMB_PX = 480
const STORE_PATH = '/storage/v1/object/public/product-images/'
export function thumbnail(url: string): string {
  if (!url) return ''
  return url.includes(STORE_PATH) && !url.includes('?') && !url.endsWith(THUMB_SUFFIX) ? url + THUMB_SUFFIX : url
}
/** Storage paths to delete for a photo: the original and its card thumb */
export function withThumbs(paths: string[]): string[] {
  return paths.flatMap(p => [p, p + THUMB_SUFFIX])
}
export function medium(url: string): string { return url || '' }
export function thumb64(url: string): string { return url || '' }

/** onError fallback — kept for safety but no longer strips transform params */
export function imgFallback(e: React.SyntheticEvent<HTMLImageElement>) {
  const img = e.currentTarget
  // A missing card thumb → the original photo (once; the original has no suffix)
  if (img.src.endsWith(THUMB_SUFFIX)) { img.src = img.src.slice(0, -THUMB_SUFFIX.length); return }
  // Strip any legacy render/image transform URLs that may still exist in DB
  if (img.src.includes('/storage/v1/render/image/')) {
    img.src = img.src
      .replace('/storage/v1/render/image/public/', '/storage/v1/object/public/')
      .split('?')[0]
  }
}
