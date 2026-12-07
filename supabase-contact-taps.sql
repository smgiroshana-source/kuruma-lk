-- Contact taps — 2026-12-07
-- One row each time a storefront visitor taps WhatsApp or Call for a shop.
-- Written only by /api/analytics/tap (service role); read only by
-- /api/vendor/data for the shop's own dashboard. No visitor's IP or number is
-- kept: `visitor` is a one-way hash that changes every day, used only to count
-- people rather than repeated taps.

create table if not exists public.contact_taps (
  id          bigserial primary key,
  vendor_id   uuid not null references public.vendors(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  kind        text not null check (kind in ('whatsapp', 'call')),
  source      text not null check (source in ('product', 'shop', 'home', 'cart')),
  visitor     text,
  created_at  timestamptz not null default now()
);

create index if not exists contact_taps_vendor_time on public.contact_taps (vendor_id, created_at desc);

-- No public access at all: RLS on with no policies, and no grants.
alter table public.contact_taps enable row level security;
revoke all on public.contact_taps from anon, authenticated;
revoke all on sequence public.contact_taps_id_seq from anon, authenticated;
