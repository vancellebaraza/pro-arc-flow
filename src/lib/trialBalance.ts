// Trial Balance rows for a date range. This is the original Trial Balance arithmetic (net per
// account, debit minus credit, rounded to cents, totals summed from the rounded rows); the only
// difference is that the lines can be limited to From..To inclusive. With From empty it gives
// exactly the figures the "As at" Trial Balance gave. Nothing here touches the network.
import {
  balancesFor,
  type AccountBalance,
  type LedgerAccountInfo,
  type LedgerLine,
} from "./reportSums";

export interface TbRow {
  id: string;
  code: string;
  name: string;
  debit: number;
  credit: number;
  net: number;
  isActive: boolean;
}

export interface TbResult {
  rows: TbRow[];
  totals: { debit: number; credit: number };
  /** total debit minus total credit; 0 = balanced */
  diff: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function buildTrialBalance(
  accounts: LedgerAccountInfo[],
  lines: LedgerLine[],
  range: { from: string; to: string },
  showZero: boolean,
): TbResult {
  const rows = balancesFor(accounts, lines, range)
    .map((b: AccountBalance) => {
      const net = round2(b.debit - b.credit);
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        debit: net > 0 ? net : 0,
        credit: net < 0 ? Math.abs(net) : 0,
        net,
        isActive: b.isActive,
      };
    })
    .filter((r) => (r.isActive || r.net !== 0) && (showZero || r.net !== 0));
  const totals = rows.reduce(
    (acc, b) => ({ debit: round2(acc.debit + b.debit), credit: round2(acc.credit + b.credit) }),
    { debit: 0, credit: 0 },
  );
  return { rows, totals, diff: round2(totals.debit - totals.credit) };
}
