'use client'
// A card photo that a server component can use (2026-11-29): asks for the
// small card copy and falls back to the original if it is missing (an old
// photo later made the cover). Server components can't attach onError.
import { thumbnail, imgFallback } from '@/lib/image'

export default function CardImg({ url, alt, className, eager = false }: { url: string; alt: string; className?: string; eager?: boolean }) {
  return <img src={thumbnail(url)} alt={alt} loading={eager ? 'eager' : 'lazy'} onError={imgFallback} className={className} />
}
