'use client'
// Counts storefront taps on WhatsApp and Call (2026-12-07). One listener for
// the whole site: a tap on a wa.me or tel: link inside an element marked
// data-tap-vendor (and optionally data-tap-product / data-tap-source) sends a
// beacon to /api/analytics/tap. Links without the mark — the vendor POS
// sending a bill on WhatsApp, for instance — are never counted.
import { useEffect } from 'react'

export default function ContactTapTracker() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a) return
      const href = a.getAttribute('href') || ''
      const kind = /^https:\/\/(api\.)?wa\.me\/\+?\d/.test(href) /* a shop's number — not the number-less Share link */ ? 'whatsapp' : href.startsWith('tel:') ? 'call' : null
      if (!kind) return
      const mark = a.closest('[data-tap-vendor]') as HTMLElement | null
      const v = mark?.dataset.tapVendor
      if (!v) return
      const p = (a.closest('[data-tap-product]') as HTMLElement | null)?.dataset.tapProduct || null
      const s = (a.closest('[data-tap-source]') as HTMLElement | null)?.dataset.tapSource || 'product'
      const body = JSON.stringify({ v, p, k: kind, s })
      try {
        if (!navigator.sendBeacon?.('/api/analytics/tap', new Blob([body], { type: 'text/plain' }))) {
          fetch('/api/analytics/tap', { method: 'POST', body, keepalive: true }).catch(() => {})
        }
      } catch { /* never block the tap */ }
      // Free second copy in Google Analytics, already on the page
      try { (window as any).gtag?.('event', 'contact_tap', { method: kind, source: s }) } catch {}
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  return null
}
