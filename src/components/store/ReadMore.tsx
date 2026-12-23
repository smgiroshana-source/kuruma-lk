'use client'
// Long text cut to a few lines on a phone, whole on a computer. The full text
// is always in the page, so Google reads all of it.
import { useState } from 'react'

export default function ReadMore({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className={open ? '' : 'max-md:relative max-md:max-h-[92px] max-md:overflow-hidden max-md:after:absolute max-md:after:inset-x-0 max-md:after:bottom-0 max-md:after:h-10 max-md:after:bg-gradient-to-t max-md:after:from-white max-md:after:to-transparent'}>{children}</div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="md:hidden min-h-[44px] pr-4 font-semibold underline underline-offset-[3px] cursor-pointer">{open ? 'Show less' : 'Read more'}</button>
    </>
  )
}
