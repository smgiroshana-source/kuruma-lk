'use client'
// The bar that stays at the top of a page on a phone: Back, search, Home
// (owner, 2026-12-24: the round Back button on the photo scrolled away with it,
// so there was no way back from further down).
import Icon from './icons'

const round = 'shrink-0 w-11 h-11 grid place-items-center rounded-full active:bg-[#F4F4F5] cursor-pointer'

export default function PhoneBar() {
  // Opened from a shared link there is nothing to go back to: the front page
  const back = () => { if (window.history.length > 1) window.history.back(); else window.location.href = '/' }
  return (
    <header id="phone-bar" className="md:hidden sticky top-0 z-30 bg-white border-b border-[#E3E4E8] flex items-center gap-1 px-1.5 h-[58px]">
      <button type="button" onClick={back} aria-label="Back" className={round}><Icon name="back" size={24} /></button>
      <form action="/" role="search" className="flex-1 min-w-0 flex items-center h-11 rounded-full bg-[#F4F4F5] pl-3.5 focus-within:ring-2 focus-within:ring-[#0F1115]">
        <Icon name="search" size={18} />
        <input name="search" type="search" required enterKeyHint="search" autoComplete="off" placeholder="Search parts" aria-label="Search parts, cars or tyre sizes"
          className="flex-1 min-w-0 h-full pl-2 pr-3 bg-transparent outline-none text-[16px] placeholder:text-[#565C66]" />
      </form>
      <a href="/" aria-label="Home" className={round}><Icon name="home" size={23} /></a>
    </header>
  )
}
