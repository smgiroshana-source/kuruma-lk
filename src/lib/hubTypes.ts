// Shared by the server (src/lib/hub.ts) and the list in the browser
export type HubRow = {
  id: string; name: string; slug: string | null; make: string | null; model: string | null
  cond: string; at: string; images: { url: string }[]
  codes?: string[]; side?: 'left' | 'right'; price?: number; show_price?: boolean
  category?: string | null; product_type?: string | null; tyre_width?: any; tyre_profile?: any; tyre_rim?: any; origin_country?: string | null
}
export type HubFacets = { code: [string, number][]; side: [string, number][]; cond: [string, number][] }
export type HubLink = { label: string; href: string; count?: number; note?: string }
