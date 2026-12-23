'use client'
import Icon from './icons'

export default function BackButton({ className, size = 24 }: { className: string; size?: number }) {
  // Opened from a shared link there is nothing to go back to: the front page
  const back = () => { if (window.history.length > 1) window.history.back(); else window.location.href = '/' }
  return <button type="button" onClick={back} aria-label="Back" className={className}><Icon name="back" size={size} /></button>
}
