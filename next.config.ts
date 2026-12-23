import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Security headers (review 2026-09-02). None were set before: the vendor
  // app could be framed by any site (clickjacking), browsers were free to
  // sniff content types, and referrers carried full URLs off-site.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
        { key: 'X-DNS-Prefetch-Control', value: 'on' },
      ],
    }]
  },
  // Product addresses that were corrected after going live. A slug normally
  // never changes; these five were set on 2026-12-07 with the name's
  // "Malasia" typo and fixed the same morning, before Google indexed them —
  // but they had been in the sitemap, so the old address must still lead
  // somewhere. Edge redirects: no function call.
  async redirects() {
    return [
      ...['215-45r-17', '205-55r-16', '225-50r-17', '185-65r-15', '175-70r-14'].map(size => ({
        source: `/product/${size}-toyo-malasia-new`,
        destination: `/product/${size}-toyo-malaysia-new`,
        permanent: true,
      })),
      // Tube brand DOLFINE was a misspelling of DOLFIN (owner, 2026-12-07);
      // the old brand hub was in the sitemap.
      { source: '/dolfine', destination: '/dolfin', permanent: true },
      // Car names misspelt on 14 parts (owner, 2026-12-23); these hubs were in
      // the sitemap.
      { source: '/suzuki/huslter/:part*', destination: '/suzuki/hustler/:part*', permanent: true },
      { source: '/suzuki/wagon/:part*', destination: '/suzuki/wagon-r/:part*', permanent: true },
    ]
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'bvuecngtxgjfzfaygdig.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
