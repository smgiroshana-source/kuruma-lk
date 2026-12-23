// A part in a row or grid: the photo, the full name (never clipped — LHS / RHS
// is at the end of it), then the make and model. Not the condition or the shop
// (owner, 2026-12-23): those are on the part's own page.
import CardImg from '@/components/CardImg'
import ProductThumb from '@/components/ProductThumb'
import { showsThumb } from '@/lib/showsThumb'
import { storefrontImages } from '@/lib/damage'
import { priceLabel, vehicleWord } from '@/lib/partLabels'
import SaveButton from './SaveButton'
import Icon from './icons'

export default function PartCard({ part, eager = false }: { part: any; eager?: boolean }) {
  const cover = storefrontImages(part.images).cover?.url
  const price = priceLabel(part)
  const make = vehicleWord(part.make, part.name), model = vehicleWord(part.model, part.name)
  const vehicle = model.toLowerCase().startsWith(make.toLowerCase()) ? model || make : [make, model].filter(Boolean).join(' ')
  return (
    <article className="relative group">
      <div className="aspect-square rounded-[18px] overflow-hidden bg-[#ECEDEF]">
        {cover ? <CardImg url={cover} alt="" eager={eager} className="w-full h-full object-cover motion-safe:transition group-hover:brightness-95" />
          : showsThumb(part) ? <ProductThumb product={part} variant="card" className="w-full h-full" />
          : <div className="w-full h-full grid place-content-center justify-items-center gap-1 text-[13px] text-[#565C66]"><Icon name="photo" size={26} />No photo yet</div>}
      </div>
      <h3 className="mt-2.5 text-[14px] md:text-[15px] leading-[1.32] font-semibold [overflow-wrap:anywhere]">
        <a href={`/product/${part.slug || part.id}`} className="after:absolute after:inset-0 after:rounded-[18px]">{part.name}</a>
      </h3>
      {price && <p className="mt-0.5 text-[14px] font-semibold">{price}</p>}
      {vehicle && <p className="mt-0.5 text-[13px] text-[#565C66]">{vehicle}</p>}
      <SaveButton id={part.id} name={part.name} size={17} className="absolute z-[1] right-1 top-1 w-11 h-11 p-[5px]" />
    </article>
  )
}
