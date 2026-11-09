// Pure maths for the Trial Balance with a From date. Integer cents throughout; dates are
// YYYY-MM-DD strings compared as strings (Nairobi calendar dates, no Date objects, no UTC shifting).
// Nothing here touches the network.
import type { LedgerAccountInfo, LedgerLine } from "./reportSums";

export interface TbRow {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  /** debit minus credit of every line dated before From (0 when From is empty) */
  openingNet: number;
  /** gross debits / credits of lines from From to To, inclusive */
  periodDebit: number;
  periodCredit: number;
  /** openingNet + periodDebit - periodCredit */
  closingNet: number;
  /** closing split: net >= 0 is Debit (an exact zero is shown in Debit, as before), net < 0 is Credit */
  closingDr: number;
  closingCr: number;
}

export interface TbTotals {
  openingDr: number;
  openingCr: number;
  periodDebit: number;
  periodCredit: number;
  closingDr: number;
  closingCr: number;
}

export interface TbChecks {
  /** opening debits minus opening credits; 0 = balanced */
  opening: number;
  /** period debits minus period credits */
  period: number;
  /** closing Dr minus closing Cr */
  closing: number;
  ok: boolean;
}

export interface TbReport {
  rows: TbRow[];
  totals: TbTotals;
  checks: TbChecks;
}

export interface TbOptions {
  /** inclusive; "" = from the start */
  from: string;
  /** inclusive; "" = up to the latest entry */
  to: string;
  /** keep accounts whose closing balance is zero (the existing "Show zero-balance accounts" switch) */
  showZero: boolean;
}

export function buildTrialBalance(
  accounts: LedgerAccountInfo[],
  lines: LedgerLine[],
  opts: TbOptions,
): TbReport {
  const { from, to, showZero } = opts;
  const sums = new Map<string, { open: number; pd: number; pc: number }>();
  for (const l of lines) {
    let cur = sums.get(l.account_id);
    if (!cur) {
      cur = { open: 0, pd: 0, pc: 0 };
      sums.set(l.account_id, cur);
    }
    if (from && l.entry_date < from) {
      cur.open += l.debit - l.credit;
    } else if (!to || l.entry_date <= to) {
      // here the date is >= From (or From is empty) and <= To (or To is empty)
      cur.pd += l.debit;
      cur.pc += l.credit;
    }
  }

  const all: TbRow[] = accounts.map((a) => {
    const s = sums.get(a.id) ?? { open: 0, pd: 0, pc: 0 };
    const closingNet = s.open + s.pd - s.pc;
    return {
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      isActive: a.is_active !== false,
      openingNet: s.open,
      periodDebit: s.pd,
      periodCredit: s.pc,
      closingNet,
      closingDr: closingNet >= 0 ? closingNet : 0,
      closingCr: closingNet < 0 ? -closingNet : 0,
    };
  });

  const rows = all.filter((r) => {
    const hasActivity = r.openingNet !== 0 || r.periodDebit !== 0 || r.periodCredit !== 0;
    // Same rule as before: an inactive account only shows while it carries a balance. With a From
    // date, an account with no opening and no movement is always hidden.
    if (!(r.isActive || r.closingNet !== 0 || (from !== "" && hasActivity))) return false;
    if (from !== "" && !hasActivity) return false;
    return showZero || r.closingNet !== 0;
  });

  const totals: TbTotals = {
    openingDr: 0,
    openingCr: 0,
    periodDebit: 0,
    periodCredit: 0,
    closingDr: 0,
    closingCr: 0,
  };
  for (const r of rows) {
    if (r.openingNet > 0) totals.openingDr += r.openingNet;
    else totals.openingCr += -r.openingNet;
    totals.periodDebit += r.periodDebit;
    totals.periodCredit += r.periodCredit;
    totals.closingDr += r.closingDr;
    totals.closingCr += r.closingCr;
  }
  const checks: TbChecks = {
    opening: totals.openingDr - totals.openingCr,
    period: totals.periodDebit - totals.periodCredit,
    closing: totals.closingDr - totals.closingCr,
    ok: false,
  };
  checks.ok = checks.opening === 0 && checks.period === 0 && checks.closing === 0;
  return { rows, totals, checks };
}
