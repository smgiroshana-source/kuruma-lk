'use client'

import { useState, useEffect } from 'react'
import { usePathname } from 'next/navigation'

export default function ScrollToTop() {
  const [visible, setVisible] = useState(false)
  const pathname = usePathname()

  useEffect(() => {
    const onScroll = () => {
      // Not on the new storefront pages: their bar stays on screen (2026-12-23)
      setVisible(window.scrollY > 300 && !document.getElementById('phone-bar'))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // A wheel over a FOCUSED number input changes its value — a mileage or a
  // price silently altered by scrolling past it. Blur instead, so the page
  // scrolls and the figure stays whatever was typed. (The spinner arrows
  // themselves are removed in globals.css.)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const el = document.activeElement as HTMLInputElement | null
      if (el?.type === 'number' && el === e.target) el.blur()
    }
    document.addEventListener('wheel', onWheel, { passive: true })
    return () => document.removeEventListener('wheel', onWheel)
  }, [])

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // On a part page it sat on top of the WhatsApp button; the home page has a
  // Home tab that goes to the top (2026-12-23)
  if (pathname === '/' || pathname?.startsWith('/product/')) return null

  return (
    <button
      onClick={scrollToTop}
      aria-label="Scroll to top"
      className={`fixed bottom-6 right-6 z-50 flex h-11 w-11 items-center justify-center rounded-full bg-orange-500 text-white shadow-lg transition-all duration-300 hover:bg-orange-600 active:scale-95 ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0 pointer-events-none'
      }`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={2.5}
        stroke="currentColor"
        className="h-5 w-5"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
      </svg>
    </button>
  )
}
