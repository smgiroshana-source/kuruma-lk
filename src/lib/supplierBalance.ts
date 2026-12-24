// ── What is still owed on a supplier bill (owner, 2026-12-24) ────────────────
// The books are in whole rupees and suppliers' papers carry cents, so a bill
// settled in full on paper can be Rs.1 out here (Prime Lanka 26NOV_PLTV_00178:
// paper 79,805.25, booked 79,806; note 3,382.42 + 608.84 rounds to 3,991).
// Once something has been paid or credited, a difference of Rs.1 either way is
// rounding, not money: the bill is settled. Two rupees is a real balance.
// Every place that shows or adds up a supplier balance uses this.

export const BILL_ROUNDING_RS = 1

export function supplierBillOwed(i: { amount?: any; amount_paid?: any; credit_total?: any }): number {
  const settled = Number(i.amount_paid || 0) + Number(i.credit_total || 0)
  const left = Number(i.amount || 0) - settled
  return settled > 0 && Math.abs(left) <= BILL_ROUNDING_RS ? 0 : left
}

/** What a payment leaves: Rs.1 short counts as nothing. Paying too much never does. */
export function leftAfterRounding(left: number, somethingSettled = true): number {
  return somethingSettled && left > 0 && left <= BILL_ROUNDING_RS ? 0 : left
}
