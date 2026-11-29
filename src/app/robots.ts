import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/siteUrl'

// Crawlers that bring no buyers (2026-11-26). The site ran out of Vercel CPU
// in Nov 2026; every crawl of a stale page is a render. SEO-tool and AI
// TRAINING crawlers read thousands of pages and send nobody back. Search
// engines (Google, Bing — which also feeds DuckDuckGo, Yahoo and ChatGPT
// search) and the AI *search* bots that link to the page (OAI-SearchBot,
// PerplexityBot) stay allowed. robots.txt is honoured by these named bots;
// one that ignores it needs a Vercel Firewall rule instead.
const NO_VISITORS = [
  'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'DataForSeoBot', 'BLEXBot',
  'PetalBot', 'Bytespider', 'SeekportBot', 'serpstatbot', 'Barkrowler',
  'GPTBot', 'CCBot', 'ClaudeBot', 'anthropic-ai', 'meta-externalagent',
  'Amazonbot', 'Applebot-Extended', 'Google-Extended', 'cohere-ai', 'Diffbot', 'ImagesiftBot',
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/vendor', '/admin', '/api', '/login', '/register', '/forgot-password', '/reset-password'],
      },
      { userAgent: NO_VISITORS, disallow: '/' },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
