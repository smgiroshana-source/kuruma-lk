'use client'
import { useState } from 'react'

export default function CopyId({ id }: { id: string }) {
  const [done, setDone] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(id); setDone(true); setTimeout(() => setDone(false), 2000) } catch {}
  }
  return (
    <button type="button" onClick={copy} aria-label={`Copy part ID ${id}`} className="min-h-11 px-2.5 text-[14px] font-semibold text-[#0F1115] underline underline-offset-[3px] cursor-pointer">
      <span role="status">{done ? 'Copied' : 'Copy'}</span>
    </button>
  )
}
