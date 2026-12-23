// A part in a row or grid: the photo, the full name (never clipped — LHS / RHS
// is at the end of it), the condition and the shop.
import CardImg from '@/components/CardImg'
import ProductThumb from '@/components/ProductThumb'
import { showsThumb } from '@/lib/showsThumb'
import { storefrontImages } from '@/lib/damage'
import { conditionLabel, priceLabel, shortShop } from '@/lib/partLabels'
import SaveButton from './SaveButton'
import Icon from './icons'

export default function PartCard({ part }: { part: any }) {
  const cover = storefrontImages(part.images).cover?.url
  const price = priceLabel(part)
  return (
    <article className="relative group">
      <div className="aspect-square rounded-[18px] overflow-hidden bg-[#ECEDEF]">
        {cover ? <CardImg url={cover} alt="" className="w-full h-full object-cover motion-safe:transition group-hover:brightness-95" />
          : showsThumb(part) ? <ProductThumb product={part} variant="card" className="w-full h-full" />
          : <div className="w-full h-full grid place-content-center justify-items-center gap-1 text-[13px] text-[#565C66]"><Icon name="photo" size={26} />No photo yet</div>}
      </div>
      <h3 className="mt-2.5 text-[14px] md:text-[15px] leading-[1.32] font-semibold [overflow-wrap:anywhere]">
        <a href={`/product/${part.slug || part.id}`} className="after:absolute after:inset-0 after:rounded-[18px]">{part.name}</a>
      </h3>
      {price && <p className="mt-0.5 text-[14px] font-semibold">{price}</p>}
      <p className="mt-0.5 text-[13px] text-[#565C66]">{[conditionLabel(part.condition), shortShop(part.vendor?.name)].filter(Boolean).join(', ')}</p>
      <SaveButton id={part.id} name={part.name} size={17} className="absolute z-[1] right-1 top-1 w-11 h-11 p-[5px]" />
    </article>
  )
}
