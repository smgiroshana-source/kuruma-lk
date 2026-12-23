// Back, Call and WhatsApp, always in reach at the foot of a phone; under the
// name on a computer. The part and shop pages (owner, 2026-12-23: Back at the
// bottom as well as at the top, Call wider). Check changes at 320, 360, 375 px.
import BackButton from './BackButton'
import Icon from './icons'

/** `price`: null = ask the shop. Left out = a page about no single part. */
export default function ContactBar({ phone, name, waHref, price, ask, className = '' }: {
  phone?: string | null; name: string; waHref: string; price?: string | null; ask: string; className?: string
}) {
  return (
    <div className={`fixed md:static inset-x-0 bottom-0 z-20 flex flex-wrap items-center gap-2 md:gap-2.5 bg-white border-t md:border-0 border-[#E3E4E8] px-4 md:px-0 pt-[11px] md:pt-5 pb-[max(14px,env(safe-area-inset-bottom))] md:pb-1 ${className}`}>
      {/* A price gets its own line; without one the phone's bar is all buttons */}
      {price !== undefined && <p className={`w-full ${price ? 'max-md:flex max-md:items-baseline max-md:gap-2' : 'max-md:hidden'}`}><span className="md:block text-[13px] text-[#565C66]">Price</span><strong className="md:block text-[17px] md:text-[23px] leading-[1.2] font-bold tracking-[-0.025em]">{price || 'Ask the shop'}</strong></p>}
      <BackButton className="md:hidden grid place-items-center w-[52px] h-[52px] rounded-full border border-[#CFD1D7] active:bg-[#F4F4F5] shrink-0" />
      {phone && <a href={`tel:${phone}`} aria-label={`Call ${name}`} className="flex items-center justify-center gap-1.5 w-[52px] min-[350px]:w-[84px] h-[52px] md:w-14 md:h-14 rounded-full border border-[#CFD1D7] hover:bg-[#F4F4F5] text-[15px] font-bold shrink-0"><Icon name="phone" size={20} /><span className="max-[349px]:hidden md:hidden">Call</span></a>}
      {waHref && <a href={waHref} target="_blank" rel="nofollow noopener" className="flex items-center justify-center gap-1.5 md:gap-2 h-[52px] md:h-14 px-2.5 md:px-[22px] flex-1 min-w-0 whitespace-nowrap rounded-full bg-[#0B7D42] hover:bg-[#096A38] text-white text-[15px] md:text-[16px] font-bold"><Icon name="chat" className="max-[374px]:hidden" /><span className="md:hidden">{ask}</span><span className="max-md:hidden">WhatsApp</span></a>}
    </div>
  )
}
