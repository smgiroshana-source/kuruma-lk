'use client'
// Says why the buyer landed here: a sold part's page redirects to similar
// parts in stock with ?sold=<part ID> (src/lib/soldRedirect.ts, 2026-12-09).
// Read in the browser, so the cached hub pages stay static; the parameter is
// then dropped from the address bar so a shared link doesn't carry it.
import { useEffect, useState } from 'react'

export default function SoldNotice() {
  const [sku, setSku] = useState<string | null>(null)

  useEffect(() => {
    const url = new URL(window.location.href)
    const sold = url.searchParams.get('sold')
    if (!sold) return
    setSku(sold.slice(0, 40))
    url.searchParams.delete('sold')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [])

  if (!sku) return null
  return (
    <div role="status" className="bg-amber-50 border-b border-amber-200">
      <div className="max-w-5xl mx-auto px-4 py-3 flex items-start gap-3 text-sm text-amber-900">
        <p className="flex-1 leading-snug">
          <span className="font-bold">The part you opened{sku ? ` (ID ${sku})` : ''} has been sold.</span>{' '}
          These similar parts are in stock.
        </p>
        <button
          type="button"
          onClick={() => setSku(null)}
          aria-label="Close"
          className="shrink-0 -my-1 w-8 h-8 rounded-full text-amber-800 hover:bg-amber-100"
        >
          ✕
        </button>
      </div>
    </div>
  )
}
