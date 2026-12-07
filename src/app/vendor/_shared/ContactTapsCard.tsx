'use client'
// "Customers who contacted you from kuruma.lk" — storefront WhatsApp / Call
// taps for this shop (2026-12-07). Data comes with the dashboard load
// (/api/vendor/data → contactTaps); taps are recorded by ContactTapTracker.
// Both shops. A tap is someone starting a WhatsApp chat or a call — not a
// sale; the shop's own records say whether one followed.

type Sum = { whatsapp: number; call: number; people: number }
export type ContactTaps = {
  today: Sum; week: Sum; month: Sum
  days: { day: string; taps: number }[]
  top: { id: string; name: string; sku: string; whatsapp: number; call: number }[]
}

export default function ContactTapsCard({ taps }: { taps: ContactTaps | null | undefined }) {
  if (!taps) return null
  const max = Math.max(1, ...taps.days.map(d => d.taps))
  const box = (label: string, s: Sum) => (
    <div className="bg-slate-50 rounded-lg px-3 py-2.5">
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-black text-slate-900 leading-tight mt-0.5">{s.people}<span className="text-xs font-semibold text-slate-400"> {s.people === 1 ? 'person' : 'people'}</span></p>
      <p className="text-[11px] text-slate-500 mt-0.5">💬 {s.whatsapp} WhatsApp · 📞 {s.call} call{s.call === 1 ? '' : 's'}</p>
    </div>
  )
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-black text-slate-900">📲 Customers who contacted you from kuruma.lk</h3>
          <p className="text-[11px] text-slate-500 leading-snug">Taps on WhatsApp or Call on your parts and shop page. A tap starts a chat or call — it isn&apos;t a sale.</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {box('Today', taps.today)}
        {box('Last 7 days', taps.week)}
        {box('Last 30 days', taps.month)}
      </div>
      <div className="mt-3">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Taps, last 14 days</p>
        <div className="flex items-end gap-1 h-12" role="img" aria-label={`Taps per day for the last 14 days: ${taps.days.map(d => d.taps).join(', ')}`}>
          {taps.days.map(d => (
            <div key={d.day} className="flex-1 flex flex-col justify-end h-full" title={`${d.day}: ${d.taps}`}>
              <div className={'rounded-sm ' + (d.taps ? 'bg-emerald-500' : 'bg-slate-100')} style={{ height: `${d.taps ? Math.max(8, (d.taps / max) * 100) : 8}%` }} />
            </div>
          ))}
        </div>
      </div>
      {taps.top.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide mb-1">Most asked-about parts, last 30 days</p>
          <ul className="space-y-1">
            {taps.top.map(t => (
              <li key={t.id} className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-slate-700 truncate"><span className="font-mono text-slate-400">{t.sku}</span> {t.name}</span>
                <span className="text-slate-500 shrink-0">{t.whatsapp ? `💬 ${t.whatsapp}` : ''}{t.whatsapp && t.call ? ' · ' : ''}{t.call ? `📞 ${t.call}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {taps.month.whatsapp + taps.month.call === 0 && (
        <p className="text-[11px] text-slate-400 mt-3">Nothing yet — counting started on 7 Dec 2026.</p>
      )}
    </div>
  )
}
