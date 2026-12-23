// The storefront's header and footer (new look). The search is a plain form to
// the home page (/?search=…), so it works before any script has loaded.
import Icon from './icons'

export const Logo = ({ className = '', plain = false }: { className?: string; plain?: boolean }) => {
  const word = <><span className="text-[#FF5A1F]">kuruma</span>.lk</>, look = `font-bold tracking-[-0.045em] ${className}`
  return plain ? <span className={look}>{word}</span> : <a href="/" className={look}>{word}</a>
}

export function SearchForm({ className = '' }: { className?: string }) {
  return (
    <form action="/" role="search" className={`flex items-center h-[52px] rounded-[26px] bg-[#F4F4F5] pl-[18px] pr-1.5 focus-within:ring-2 focus-within:ring-[#0F1115] ${className}`}>
      <Icon name="search" />
      <input name="search" type="search" required enterKeyHint="search" autoComplete="off" placeholder="Search parts, cars or tyre sizes" aria-label="Search parts, cars or tyre sizes"
        className="flex-1 min-w-0 h-full px-2.5 bg-transparent outline-none text-[16px] placeholder:text-[#565C66]" />
      <button className="h-10 px-4 rounded-full bg-[#0F1115] text-white text-[14px] font-semibold cursor-pointer">Search</button>
    </form>
  )
}

export function StoreHeader({ className = '' }: { className?: string }) {
  const link = 'px-3.5 py-3 rounded-full hover:bg-[#F4F4F5]'
  return (
    <header className={`sticky top-0 z-30 bg-white ${className}`}>
      <div className="max-w-[1240px] mx-auto px-6 py-4 grid grid-cols-[auto_minmax(0,640px)_auto] items-center justify-between gap-6">
        <Logo className="text-[27px]" />
        <SearchForm />
        <nav aria-label="Pages" className="flex font-semibold"><a href="/?tab=shops" className={link}>Shops</a><a href="/?saved=1" className={link}>Saved</a></nav>
      </div>
    </header>
  )
}

/** `makes`: links to the car make pages (the home page: Google follows them) */
export function StoreFooter({ className = '', makes = [] }: { className?: string; makes?: string[] }) {
  return (
    <footer className={`bg-[#F4F4F5] text-[#0F1115] ${className}`}>
      <div className="max-w-[1240px] mx-auto px-5 md:px-6 py-8 flex flex-col md:flex-row md:items-center gap-3 md:gap-8">
        <Logo className="text-[21px]" />
        <p className="text-[14px] text-[#565C66]">Auto parts and tyres from shops across Sri Lanka</p>
        <nav aria-label="More pages" className="md:ml-auto flex gap-5 text-[14px] font-medium">
          <a href="/" className="py-2.5 hover:underline">All parts</a><a href="/tyres" className="py-2.5 hover:underline">Tyres</a><a href="/?tab=shops" className="py-2.5 hover:underline">Shops</a>
        </nav>
      </div>
      {makes.length > 0 && <nav aria-label="Parts by make" className="max-w-[1240px] mx-auto px-5 md:px-6 pb-8 -mt-4 flex flex-wrap gap-x-5 text-[14px] text-[#565C66]">
        {makes.map(m => <a key={m} href={`/${m.toLowerCase()}`} className="py-2.5 hover:underline">{m} parts</a>)}
      </nav>}
    </footer>
  )
}
