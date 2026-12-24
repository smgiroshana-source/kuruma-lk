-- ─────────────────────────────────────────────────────────────────────────────
-- Which month's VAT a supplier's credit note goes in — WHEEL MART
-- (owner's accountant, 2026-12-24)
--
-- The VAT period is the QUARTER (VAT Act, "taxable period" (3)(b), from
-- 1 Oct 2025), so a note that arrives after its own month was finalised may be
-- taken in a later month of the same quarter. Prime Lanka's PLT/CRN/006206 and
-- 006207 are dated 18 Nov 2026 and arrived in December, November being locked.
--
-- vat_period  YYYY-MM the note's VAT is counted in; NULL = the month of
--             credit_note_date. The printed date itself never changes.
--
-- One new column; nothing existing changes. RLS on the table is unchanged.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.supplier_credit_notes add column if not exists vat_period text;

alter table public.supplier_credit_notes drop constraint if exists supplier_credit_notes_vat_period_check;
alter table public.supplier_credit_notes add constraint supplier_credit_notes_vat_period_check
  check (vat_period is null or vat_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

select 'credit note VAT month column added' as status;
