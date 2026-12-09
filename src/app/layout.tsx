import type { Metadata, Viewport } from 'next'
import ContactTapTracker from '@/components/ContactTapTracker'
import SoldNotice from '@/components/SoldNotice'
import { safeJsonLd } from '@/lib/security'
import Script from 'next/script'
import './globals.css'
import { AuthProvider } from '@/components/AuthProvider'
import ScrollToTop from '@/components/ScrollToTop'
import { SITE_URL } from '@/lib/siteUrl'

// Google tag (GA4 / Google Ads) — measurement IDs are public by design
const GA_ID = 'G-5E9P59B4WZ'


export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#f97316',
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'kuruma.lk — Auto Parts Marketplace Sri Lanka',
    template: '%s | kuruma.lk',
  },
  description: 'Sri Lanka\'s largest marketplace for auto parts & tyres — 5,000+ genuine, aftermarket & reconditioned parts for Wagon R, Prius, Aqua, Vezel, Fit & more. WhatsApp verified sellers directly for today\'s best price.',
  keywords: [
    'auto parts Sri Lanka', 'car parts online', 'vehicle spare parts',
    'Toyota parts Sri Lanka', 'Honda parts Sri Lanka', 'brake pads',
    'engine parts', 'transmission parts', 'kuruma.lk',
    'car accessories Sri Lanka', 'aftermarket parts', 'OEM parts',
    'auto spare parts Colombo', 'vehicle parts marketplace',
  ],
  authors: [{ name: 'kuruma.lk' }],
  creator: 'kuruma.lk',
  publisher: 'kuruma.lk',
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_LK',
    url: SITE_URL,
    siteName: 'kuruma.lk',
    title: 'kuruma.lk — Auto Parts Marketplace Sri Lanka',
    description: 'Find auto parts from trusted dealers across Sri Lanka. Compare prices, WhatsApp sellers directly.',
    images: [
      {
        url: '/og-image.jpg',
        width: 1200,
        height: 630,
        alt: 'kuruma.lk — Auto Parts Marketplace',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'kuruma.lk — Auto Parts Marketplace Sri Lanka',
    description: 'Find auto parts from trusted dealers across Sri Lanka.',
    images: ['/og-image.jpg'],
  },
  alternates: {
    canonical: SITE_URL,
  },
  icons: {
    // SVG first (crisp everywhere), PNG fallback ≥48px for Google's favicon
    // crawler, plus the classic /favicon.ico (branded — no more Vercel triangle).
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.json',
  category: 'automotive',
  other: {
    'google-site-verification': process.env.GOOGLE_SITE_VERIFICATION || '',
  },
}

// JSON-LD structured data for the website
const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'kuruma.lk',
  url: SITE_URL,
  description: 'Sri Lanka\'s multi-vendor auto parts marketplace',
  potentialAction: {
    '@type': 'SearchAction',
    target: {
      '@type': 'EntryPoint',
      urlTemplate: `${SITE_URL}/?search={search_term_string}`,
    },
    'query-input': 'required name=search_term_string',
  },
}

const orgJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'kuruma.lk',
  url: SITE_URL,
  logo: `${SITE_URL}/logo.png`,
  sameAs: [],
  contactPoint: {
    '@type': 'ContactPoint',
    contactType: 'customer service',
    availableLanguage: ['English', 'Sinhala', 'Tamil'],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(websiteJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(orgJsonLd) }}
        />
      </head>
      <body className="bg-slate-50 text-slate-900 min-h-screen">
        <AuthProvider>
          <SoldNotice />
          {children}
          <ScrollToTop />
          <ContactTapTracker />
        </AuthProvider>
        <script dangerouslySetInnerHTML={{ __html: `if('serviceWorker' in navigator){navigator.serviceWorker.getRegistrations().then(function(r){r.forEach(function(sw){sw.unregister()})})}` }} />
        {/* Google tag — afterInteractive so it never blocks page render */}
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
        <Script id="gtag-init" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: `
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_ID}');
        ` }} />
      </body>
    </html>
  )
}
