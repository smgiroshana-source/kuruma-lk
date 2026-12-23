// Where the visitor is on the home page, kept in the address so the phone's
// Back button, a shared link and a reload all land on the same thing
// (2026-12-23; a search used to be lost the moment a part was opened).
export type StoreNav = {
  view: '' | 'shops' | 'saved'
  q: string; part: string; cond: string; make: string; shop: string; sort: string
}
export const HOME: StoreNav = { view: '', q: '', part: '', cond: '', make: '', shop: '', sort: '' }

export function readNav(search: string): StoreNav {
  const u = new URLSearchParams(search), v = (k: string) => (u.get(k) || '').trim().slice(0, 100)
  return { ...HOME, view: u.get('saved') ? 'saved' : u.get('tab') === 'shops' ? 'shops' : '', q: v('search'), part: v('part'), cond: v('condition'), make: v('make'), shop: v('shop'), sort: v('sort') }
}

export function navUrl(n: StoreNav): string {
  const u = new URLSearchParams()
  if (n.view === 'saved') u.set('saved', '1')
  else if (n.view === 'shops') u.set('tab', 'shops')
  else for (const [k, v] of [['search', n.q], ['part', n.part], ['condition', n.cond], ['make', n.make], ['shop', n.shop], ['sort', n.sort]]) if (v) u.set(k, v)
  const s = u.toString()
  return s ? `/?${s}` : '/'
}
