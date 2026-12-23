'use client'
// A card photo that a server component can use (2026-11-29): asks for the
// small card copy and falls back to the original if it is missing (an old
// photo later made the cover). Server components can't attach onError.
import { thumbnail, imgFallback, THUMB_SUFFIX } from '@/lib/image'

export default function CardImg({ url, alt, className, eager = false }: { url: string; alt: string; className?: string; eager?: boolean }) {
  // A missing card copy can fail before the page comes alive, and then onError
  // never runs: check once when it does (2026-12-23)
  const settle = (img: HTMLImageElement | null) => {
    if (img?.complete && !img.naturalWidth && img.src.endsWith(THUMB_SUFFIX)) img.src = url
  }
  return <img ref={settle} src={thumbnail(url)} alt={alt} loading={eager ? 'eager' : 'lazy'} onError={imgFallback} className={className} />
}
