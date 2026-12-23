'use client'
// The part's photos: swipe on a phone, thumbnails on a computer, tap for the
// whole screen. Most photos are 4:3, and so is the frame, so nothing is cut
// off; a tall photo is shown whole on a blurred copy of itself.
import { useEffect, useRef, useState } from 'react'
import { imgFallback } from '@/lib/image'
import Icon from '@/components/store/icons'
import SaveButton from '@/components/store/SaveButton'

type Photo = { id: string; url: string; is_damage?: boolean | null }
const round = 'w-[46px] h-[46px] rounded-full bg-white/95 grid place-items-center cursor-pointer'

export default function PartGallery({ part, photos, damageText, children }: {
  part: { id: string; name: string; url: string }
  photos: Photo[]
  damageText: string
  children?: React.ReactNode   // shown when there are no photos
}) {
  const track = useRef<HTMLDivElement>(null)
  const full = useRef<HTMLDialogElement>(null)
  const fullTrack = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const [open, setOpen] = useState(false)
  const [tall, setTall] = useState<Record<string, boolean>>({})
  const [copied, setCopied] = useState(false)
  const n = photos.length

  // A photo that finished loading before the page came alive never fires onLoad
  const measure = (id: string, img: HTMLImageElement | null) => {
    if (!img?.naturalWidth || img.naturalWidth / img.naturalHeight >= 1.3) return
    setTall(t => t[id] ? t : { ...t, [id]: true })
  }
  useEffect(() => {
    track.current?.querySelectorAll<HTMLImageElement>('img[data-id]').forEach(i => { if (i.complete) measure(i.dataset.id!, i) })
  }, [])

  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const go = (el: HTMLDivElement | null, i: number, jump = false) => el?.scrollTo({ left: Math.max(0, Math.min(n - 1, i)) * el.clientWidth, behavior: jump || calm() ? 'auto' : 'smooth' })
  const seen = (el: HTMLDivElement) => { const i = Math.round(el.scrollLeft / (el.clientWidth || 1)); if (i !== at && i >= 0 && i < n) setAt(i) }
  const keys = (e: React.KeyboardEvent, el: HTMLDivElement | null) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault(); go(el, at + (e.key === 'ArrowRight' ? 1 : -1))
  }

  // One step in the history, so the phone's own Back closes the photo instead
  // of leaving the page
  const stepped = useRef(false)
  function show() {
    if (full.current?.open) return
    setOpen(true); full.current?.showModal()
    window.history.pushState(null, '', window.location.href); stepped.current = true
  }
  useEffect(() => {
    const pop = () => { stepped.current = false; if (full.current?.open) full.current.close() }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  useEffect(() => { if (open) go(fullTrack.current, at, true) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  function closed() {
    setOpen(false); go(track.current, at, true)
    if (stepped.current) { stepped.current = false; window.history.back() }
  }

  async function share() {
    if (navigator.share) { try { await navigator.share({ title: part.name, url: part.url }) } catch {} return }
    try { await navigator.clipboard.writeText(part.url); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch {}
  }

  const damageTag = <span className="absolute left-4 top-4 rounded-full bg-[#FFD84D] text-[#0F1115] text-[13px] font-semibold px-3 py-1">Damage photo</span>

  return (
    <div className="relative md:sticky md:top-[100px]">
      <div className="relative md:rounded-[24px] overflow-hidden bg-[#ECEDEF]">
        {n > 0 ? (
          <div ref={track} onScroll={e => seen(e.currentTarget)} onKeyDown={e => keys(e, track.current)} tabIndex={0} role="group" aria-label={`Photos of ${part.name}`}
            className="flex overflow-x-auto snap-x snap-mandatory scrollbar-none focus-visible:outline-none">
            {photos.map((p, i) => (
              <div key={p.id} onClick={show} className="relative w-full shrink-0 snap-start overflow-hidden cursor-zoom-in aspect-[4/3] max-h-[60vh] md:max-h-none">
                {tall[p.id] && <div aria-hidden="true" className="absolute -inset-8 bg-cover bg-center blur-2xl opacity-60" style={{ backgroundImage: `url("${p.url.replace(/["\\\n]/g, '')}")` }} />}
                <img src={p.url} data-id={p.id} alt={`${part.name}, ${p.is_damage ? 'damage photo' : `photo ${i + 1} of ${n}`}`}
                  loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'auto'} onError={imgFallback} onLoad={e => measure(p.id, e.currentTarget)}
                  className={`relative w-full h-full ${tall[p.id] ? 'object-contain' : 'object-cover'}`} />
                {p.is_damage && damageTag}
                {p.is_damage && damageText && <p className="absolute inset-x-0 bottom-0 px-4 py-3 pr-20 bg-[#0F1115]/75 text-white text-[14px] leading-snug">{damageText}</p>}
              </div>
            ))}
          </div>
        ) : children}
        {n > 1 && <span className="absolute right-4 bottom-3.5 md:bottom-4 rounded-full bg-[#0F1115]/75 text-white text-[13px] font-semibold px-3 py-1 tabular-nums pointer-events-none">{at + 1} / {n}</span>}
        <div className="absolute right-3.5 top-3.5 flex gap-2">
          <button type="button" onClick={share} aria-label="Share this part" className={round}><Icon name="share" /></button>
          <SaveButton id={part.id} name={part.name} className="w-[46px] h-[46px]" />
        </div>
        <span role="status" className={copied ? 'absolute right-3.5 top-[68px] rounded-full bg-[#0F1115] text-white text-[13px] font-semibold px-3 py-1.5' : 'sr-only'}>{copied ? 'Link copied' : ''}</span>
      </div>

      {n > 1 && (
        <div className="hidden md:flex flex-wrap gap-2.5 mt-3">
          {photos.map((p, i) => (
            <button key={p.id} type="button" onClick={() => go(track.current, i)} aria-label={p.is_damage ? 'Damage photo' : `Photo ${i + 1}`} aria-current={i === at || undefined}
              className={`relative w-[76px] h-[76px] rounded-[14px] overflow-hidden cursor-pointer ${i === at ? 'ring-2 ring-[#0F1115] ring-offset-2' : 'opacity-65 hover:opacity-100'}`}>
              <img src={p.url} alt="" loading="lazy" onError={imgFallback} className="w-full h-full object-cover" />
              {p.is_damage && <span className="absolute inset-x-0 bottom-0 bg-[#FFD84D] text-[#0F1115] text-[12px] font-semibold text-center">Damage</span>}
            </button>
          ))}
        </div>
      )}

      {n > 0 && (
        <dialog ref={full} onClose={closed} aria-label={`Photos of ${part.name}, full screen`} className="m-0 p-0 w-screen h-dvh max-w-none max-h-none bg-black text-white">
          {open && (<>
            <div ref={fullTrack} onScroll={e => seen(e.currentTarget)} onKeyDown={e => keys(e, fullTrack.current)} tabIndex={0} className="flex w-full h-full overflow-x-auto snap-x snap-mandatory scrollbar-none focus-visible:outline-none">
              {photos.map((p, i) => (
                <div key={p.id} className="w-full h-full shrink-0 snap-start grid place-items-center">
                  <img src={p.url} alt={`${part.name}, ${p.is_damage ? 'damage photo' : `photo ${i + 1} of ${n}`}`} loading={Math.abs(i - at) < 2 ? 'eager' : 'lazy'} onError={imgFallback} className="max-w-full max-h-dvh object-contain" />
                </div>
              ))}
            </div>
            {photos[at]?.is_damage && damageText && <p className="absolute inset-x-0 top-0 p-4 pr-20 bg-[#0F1115]/75 text-[14px]">Damage: {damageText}</p>}
            <button type="button" onClick={() => full.current?.close()} aria-label="Close photos" className="absolute right-3.5 top-3.5 w-[46px] h-[46px] rounded-full bg-white text-[#0F1115] grid place-items-center cursor-pointer"><Icon name="close" /></button>
            {n > 1 && (<>
              <button type="button" onClick={() => go(fullTrack.current, at - 1)} aria-label="Previous photo" className="hidden md:grid absolute left-4 top-1/2 w-[46px] h-[46px] rounded-full bg-white text-[#0F1115] place-items-center cursor-pointer"><Icon name="back" /></button>
              <button type="button" onClick={() => go(fullTrack.current, at + 1)} aria-label="Next photo" className="hidden md:grid absolute right-4 top-1/2 w-[46px] h-[46px] rounded-full bg-white text-[#0F1115] place-items-center cursor-pointer"><Icon name="next" /></button>
              <span className="absolute left-1/2 -translate-x-1/2 bottom-6 rounded-full bg-[#0F1115]/75 text-[14px] font-semibold px-3 py-1 tabular-nums">{at + 1} / {n}</span>
            </>)}
          </>)}
        </dialog>
      )}
    </div>
  )
}
