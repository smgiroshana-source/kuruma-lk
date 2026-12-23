// The storefront's line icons: one weight, no emojis.
const PATHS = {
  back: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  heart: <path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z" />,
  share: <path d="M12 15V4m0 0L8 8m4-4 4 4M5 12v7h14v-7" />,
  tick: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.5 2.5 5.5-6" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  chat: <path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z" />,
  alert: <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.1" /></>,
  home: <path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z" />,
  shop: <path d="M4 10h16l-1-5H5zM5 10v10h14V10M10 20v-5h4v5" />,
  car: <><path d="M3 16v-4l2-5h11l4 4 2 1v4h-2M8 16h7" /><circle cx="6" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></>,
  down: <path d="m6 9 6 6 6-6" />,
  photo: <><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="10.5" r="1.6" /><path d="m5 18 5-4.5 3 2.5 3-3 4 4" /></>,
} as const

export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      {PATHS[name]}
    </svg>
  )
}
