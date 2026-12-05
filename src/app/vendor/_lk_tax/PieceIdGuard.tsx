'use client'
// Add Product, WHEEL MART: a Part ID typed as a piece of an existing item
// (147040A1 → 147040) is steered to "Remove a piece" on that item, which
// numbers it, links it and records it against the assembly (owner, 2026-12-05).
// See src/lib/pieceSku.ts.

import { nextPieceSkuOf } from '@/lib/pieceSku'

export default function PieceIdGuard({ typed, parent, products, override, onOverride, onOpenParent }: {
  typed: string
  parent: any
  products: any[]
  override: boolean
  onOverride: (v: boolean) => void
  onOpenParent: () => void
}) {
  const inStock = Number(parent.quantity) > 0
  const next = nextPieceSkuOf(parent.sku, products)
  return (
    <div className="mt-2 rounded-lg border-2 border-indigo-300 bg-indigo-50 p-3 space-y-2">
      <p className="text-xs font-bold text-indigo-900">
        🔧 {typed} looks like a piece of <span className="font-mono">{parent.sku}</span> — {parent.name}
      </p>
      {inStock ? (<>
        <p className="text-[11px] text-indigo-800 leading-snug">
          Use <strong>Remove a piece</strong> on {parent.sku} instead. It gives the next ID (<span className="font-mono font-bold">{next}</span>),
          writes where the piece came from, and shows on {parent.sku} what has been taken off it.
        </p>
        <button type="button" onClick={onOpenParent}
          className="min-h-[44px] px-4 rounded-lg bg-indigo-600 text-white text-xs font-bold active:bg-indigo-700">
          Open {parent.sku} → Remove a piece
        </button>
        <label className="flex items-start gap-1.5 text-[11px] text-slate-600 cursor-pointer">
          <input type="checkbox" checked={override} onChange={e => onOverride(e.target.checked)} className="w-3.5 h-3.5 mt-px shrink-0" />
          <span>It is not a piece of {parent.sku} — add it as its own item</span>
        </label>
      </>) : (
        <p className="text-[11px] text-indigo-800 leading-snug">
          {parent.sku} has none in stock, so a piece can't be taken off it. Add it here only if it really is a separate item.
        </p>
      )}
    </div>
  )
}
