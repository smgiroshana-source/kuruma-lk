import { Geist } from 'next/font/google'

// The storefront's typeface (new look, 2026-12). next/font serves it from our
// own site: no request to Google, no layout shift. Vendor screens keep theirs.
export const storeFont = Geist({ subsets: ['latin'], display: 'swap' })
