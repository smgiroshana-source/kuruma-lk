// ── Make / model hub addresses back to database values — 2026-12-07 ─────────
// Hub slugs drop punctuation: "X-Trail" → x-trail, "C-HR" → c-hr, "Wagon R" →
// wagon-r. The pages turned the slug back into a query by swapping "-" for a
// space, so "x-trail" looked for "x trail" and every model with a dash in its
// name (X-Trail, C-HR, ZR-V) answered 404 while the sitemap listed it —
// Search Console's "Not found (404)" mail of 7 Dec 2026.

/** An ilike pattern for a hub slug: each "-" matches one character, so
 *  "x-trail" finds "X-Trail" and "X Trail" alike. Slugs hold only a–z, 0–9
 *  and "-", so there is nothing else to escape. */
export function slugIlike(slug: string): string {
  return String(slug || '').replace(/[^a-z0-9-]/gi, '').replace(/-/g, '_')
}

/** The heading for a slug, keeping a stored dash: "c-hr" + stored "C-HR" →
 *  "C-HR", "x-trail" → "X-Trail"; "wagon-r" → "Wagon R". */
export function hubDisplay(slug: string, stored?: string | null): string {
  const word = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  if (stored && stored.includes('-')) {
    return stored.trim().replace(/[A-Za-z0-9]+/g, w => w.length <= 3 ? w.toUpperCase() : word(w))
  }
  return String(slug || '').split('-').map(word).join(' ')
}
