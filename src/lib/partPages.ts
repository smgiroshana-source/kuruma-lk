// ── Car + part-type pages: /suzuki/wagon-r/front-bumper — 2026-11-29 ─────────
// Search Console (6 months to 28 Nov 2026): the searches kuruma.lk nearly wins
// are a car and a part — "wagon r front bumper price in sri lanka" (pos 10),
// "wagon r headlight price" (9), "wagon r hybrid battery price" (12) — and
// Google could only offer one product or the whole Wagon R page. A page per
// car × part type answers them exactly.
//
// The part type comes from partType() (src/lib/demand.ts — the same sorting the
// Sakura "What to order" report uses), so a new pattern there gives a new page.
// Slugs and headings use the words people SEARCH ("headlight", not "headlamp";
// "buffer" is said in Sri Lanka for a bumper), the rest is the type's own name.

import { partType } from './demand'

/** Pages whose parts were filed under the wrong kind until 2026-12-23 ("Wagon R
 *  half cuts" were front grills). Google knows these addresses, so when a car
 *  has nothing left under the old one, it forwards to where the parts went. */
export const MOVED_PART: Record<string, string> = {
  'half-cut': 'grill', seat: 'seat-belt', radiator: 'radiator-panel', condenser: 'radiator', 'suspension-arm': 'wiper',
}

/** A group needs this many parts in stock to be listed in the sitemap/linked
 *  and indexed; fewer still renders (a product's breadcrumb never 404s) as noindex. */
export const PART_PAGE_MIN = 3

type PartSeo = { slug: string; label: string; also?: string }
const OVERRIDES: Record<string, PartSeo> = {
  'Headlamp': { slug: 'headlight', label: 'Headlight', also: 'Head Lamp' },
  'Tail lamp': { slug: 'tail-light', label: 'Tail Light', also: 'Tail Lamp' },
  'Front bumper': { slug: 'front-bumper', label: 'Front Bumper', also: 'Front Buffer' },
  'Rear bumper': { slug: 'rear-bumper', label: 'Rear Bumper', also: 'Rear Buffer' },
  'Bumper': { slug: 'bumper', label: 'Bumper', also: 'Buffer' },
  'Hybrid / EV battery': { slug: 'hybrid-battery', label: 'Hybrid Battery', also: 'HV Battery' },
  'Radiator grill': { slug: 'grill', label: 'Front Grill', also: 'Shell' },
  'Shock absorber / strut': { slug: 'shock-absorber', label: 'Shock Absorber' },
  'Suspension arm / link': { slug: 'suspension-arm', label: 'Suspension Arm' },
  'Brake accumulator': { slug: 'brake-accumulator', label: 'Brake Accumulator' },
  'Side mirror': { slug: 'side-mirror', label: 'Side Mirror' },
  'Gearbox / CVT': { slug: 'gearbox', label: 'Gearbox', also: 'CVT' },
  'ECU / control unit': { slug: 'ecu', label: 'ECU', also: 'Control Unit' },
  'Tailgate / boot': { slug: 'tailgate', label: 'Tailgate', also: 'Boot Door' },
  'Inner guard / splash': { slug: 'inner-guard', label: 'Inner Guard' },
  'Windscreen / glass': { slug: 'windscreen', label: 'Windscreen', also: 'Glass' },
  'Drive shaft / axle': { slug: 'drive-shaft', label: 'Drive Shaft', also: 'Axle' },
  'Hub / bearing': { slug: 'hub-bearing', label: 'Hub & Bearing' },
  'Spark plug / coil': { slug: 'ignition-coil', label: 'Ignition Coil', also: 'Spark Plug' },
  'Brake booster / master': { slug: 'brake-booster', label: 'Brake Booster', also: 'Brake Master' },
  'Brake pads / discs': { slug: 'brake-pads', label: 'Brake Pads', also: 'Discs' },
  'A/C compressor': { slug: 'ac-compressor', label: 'A/C Compressor' },
  'Audio / display': { slug: 'audio-display', label: 'Audio & Display' },
  'Fuse box / wiring': { slug: 'fuse-box-wiring', label: 'Fuse Box & Wiring' },
  'Intercooler / oil cooler': { slug: 'intercooler', label: 'Intercooler', also: 'Oil Cooler' },
  'Garnish / panel': { slug: 'garnish', label: 'Garnish & Panel' },
  'Indicator / other lamp': { slug: 'indicator-lamp', label: 'Indicator & Other Lamp' },
  'Handle / lock': { slug: 'handle-lock', label: 'Handle & Lock' },
  'Hose / pipe': { slug: 'hose-pipe', label: 'Hose & Pipe' },
  'Body shell / half cut': { slug: 'half-cut', label: 'Half Cut', also: 'Body Shell' },
  'Dicky shock / damper': { slug: 'dicky-shock', label: 'Dicky Shock', also: 'Tailgate Damper' },
  'Bumper retainer / reinforcement': { slug: 'bumper-retainer', label: 'Bumper Retainer', also: 'Reinforcement' },
  'Wheel / rim': { slug: 'wheel-rim', label: 'Wheel Rim', also: 'Alloy Wheel' },
  'Engine / CVT oil & fluids': { slug: 'oil-fluids', label: 'Oil & Fluids' },
}
// Not a car-part page: tyres have their own size pages, "Other …" is a leftover
const SKIP = new Set(['Tyre / tube'])

const slugify = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const titleCase = (s: string) => s.replace(/\b[a-z]/g, c => c.toUpperCase())

/** The page a part belongs to, or null (unsorted names, tyres). */
export function partPageOf(name: string, category?: string | null): PartSeo | null {
  const type = partType(name, category)
  if (type.startsWith('Other') || SKIP.has(type)) return null
  return OVERRIDES[type] || { slug: slugify(type), label: titleCase(type) }
}

/** Same slug rule as the make/model hubs (src/app/[make]/page.tsx) */
export const hubSlug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')

/** "Front Bumper (Front Buffer)" — the heading carries the second search word */
export const partHeading = (p: PartSeo) => p.also ? `${p.label} (${p.also})` : p.label

/** Groups a model's in-stock parts into part pages, biggest first */
export function groupByPart<T extends { name: string; category?: string | null }>(products: T[]) {
  const groups = new Map<string, { seo: PartSeo; items: T[] }>()
  for (const p of products) {
    const seo = partPageOf(p.name, p.category)
    if (!seo) continue
    const g = groups.get(seo.slug) || { seo, items: [] }
    g.items.push(p)
    groups.set(seo.slug, g)
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length)
}
