'use client'
// The heart. Same list the home page's Saved panel uses (kept on the device).
import { useSyncExternalStore } from 'react'
import Icon from './icons'

const KEY = 'kuruma_wishlist', CHANGED = 'kuruma-saved'
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const subscribe = (f: () => void) => {
  window.addEventListener('storage', f); window.addEventListener(CHANGED, f)
  return () => { window.removeEventListener('storage', f); window.removeEventListener(CHANGED, f) }
}

export default function SaveButton({ id, name, className = '', size = 20, children }: { id: string; name: string; className?: string; size?: number; children?: React.ReactNode }) {
  const saved = useSyncExternalStore(subscribe, () => read().includes(id), () => false)
  function toggle() {
    const list = read()
    try { localStorage.setItem(KEY, JSON.stringify(list.includes(id) ? list.filter(x => x !== id) : [...list, id])) } catch {}
    window.dispatchEvent(new Event(CHANGED))
  }
  return (
    <button type="button" onClick={toggle} aria-pressed={saved} aria-label={`Save ${name}`} className={`cursor-pointer ${className}`}>
      <span className="grid place-items-center w-full h-full rounded-full bg-white/95">
        <Icon name="heart" size={size} className={saved ? 'fill-[#FF5A1F] stroke-[#FF5A1F]' : ''} />
      </span>
      {children}
    </button>
  )
}
