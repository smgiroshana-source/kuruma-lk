'use client'
// A filter pill: the phone's own menu behind our look
import Icon from './icons'

export default function Pick({ label, any, value, options, onChange, always = false, className = 'bg-white' }: {
  label: string; any?: string; value: string; options: [string, string, number?][]; onChange: (v: string) => void
  always?: boolean   // worth showing with a single choice (Sort)
  className?: string
}) {
  if (options.length < 2 && !value && !always) return null
  return (
    <span className={`relative shrink-0 inline-flex items-center h-[42px] rounded-full text-[14px] font-medium focus-within:ring-2 focus-within:ring-[#0F1115] ${value ? 'bg-[#0F1115] text-white' : className}`}>
      <span className="pl-4 pr-9 whitespace-nowrap" aria-hidden="true">{value ? options.find(o => o[0] === value)?.[1] || value : label}</span>
      <Icon name="down" size={15} className="absolute right-3.5 pointer-events-none" />
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-[16px] text-[#0F1115]">
        <option value="">{any || `Any ${label.toLowerCase()}`}</option>
        {options.map(([v, l, n]) => <option key={v} value={v}>{n ? `${l} (${n.toLocaleString('en-US')})` : l}</option>)}
      </select>
    </span>
  )
}
