'use client'
// The heart. Same list the home page's Saved panel uses (kept on the device).
import { useMemo, useSyncExternalStore } from 'react'
import Icon from './icons'

const KEY = 'kuruma_wishlist', CHANGED = 'kuruma-saved'
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const subscribe = (f: () => void) => {
  window.addEventListener('storage', f); window.addEventListener(CHANGED, f)
  return () => { window.removeEventListener('storage', f); window.removeEventListener(CHANGED, f) }
}

/** Take parts off the saved list (sold ones, from the Saved page) */
export function unsave(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(read().filter(x => !ids.includes(x)))) } catch {}
  window.dispatchEvent(new Event(CHANGED))
}
const raw = () => { try { return localStorage.getItem(KEY) || '[]' } catch { return '[]' } }
/** The saved part ids, newest last. Empty while the server draws the page. */
export function useSavedIds(): string[] {
  const s = useSyncExternalStore(subscribe, raw, () => '[]')
  return useMemo(() => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : [] } catch { return [] } }, [s])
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
