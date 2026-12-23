// Every part behind a make / car / car + part page (src/lib/hub.ts). Public and
// the same for everyone, so it is cached like the pages: built once, refreshed
// daily and by any stock change (revalidateProductPage, src/lib/stock.ts).
import { NextResponse } from 'next/server'
import { hubList } from '@/lib/hub'

export const dynamic = 'force-static'
export const revalidate = 86400
export async function generateStaticParams() { return [] }

export async function GET(_: Request, { params }: { params: Promise<{ car: string[] }> }) {
  const { car } = await params
  if (car.length > 3 || !car.every(s => /^[a-z0-9-]{1,60}$/.test(s))) return NextResponse.json({ products: [] }, { status: 404 })
  const products = await hubList(car)
  return NextResponse.json({ products }, { status: products.length ? 200 : 404 })
}
