// Pure maths for the date-filtered statements (Trial Balance, Profit & Loss, Balance Sheet).
// Money is summed in integer cents. Dates are YYYY-MM-DD strings compared as strings, so a date
// never shifts by a day. Nothing here touches the network.

export interface LedgerLine {
  account_id: string;
  /** YYYY-MM-DD */
  entry_date: string;
  /** cents */
  debit: number;
  /** cents */
  credit: number;
}

export interface LedgerAccountInfo {
  id: string;
  code: string;
  name: string;
  type: string;
  is_active: boolean;
}

export interface DateRange {
  /** inclusive; "" or undefined = no lower bound */
  from?: string;
  /** inclusive; "" or undefined = no upper bound */
  to?: string;
}

export interface AccountBalance {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  /** currency units (cents / 100), gross */
  debit: number;
  credit: number;
  /** normal-side balance: debit - credit for assets/expenses, credit - debit for the rest */
  balance: number;
}

export function inRange(date: string, r: DateRange) {
  return (!r.from || date >= r.from) && (!r.to || date <= r.to);
}

/** Gross debit and credit cents per account for the lines inside the range. */
export function sumLines(lines: LedgerLine[], r: DateRange) {
  const sums = new Map<string, { debit: number; credit: number }>();
  for (const l of lines) {
    if (!inRange(l.entry_date, r)) continue;
    const cur = sums.get(l.account_id);
    if (cur) {
      cur.debit += l.debit;
      cur.credit += l.credit;
    } else sums.set(l.account_id, { debit: l.debit, credit: l.credit });
  }
  return sums;
}

export function balancesFor(
  accounts: LedgerAccountInfo[],
  lines: LedgerLine[],
  r: DateRange,
): AccountBalance[] {
  const sums = sumLines(lines, r);
  return accounts.map((acc) => {
    const s = sums.get(acc.id) ?? { debit: 0, credit: 0 };
    const debitNormal = acc.type === "asset" || acc.type === "expense";
    const cents = debitNormal ? s.debit - s.credit : s.credit - s.debit;
    return {
      id: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      isActive: acc.is_active !== false,
      debit: s.debit / 100,
      credit: s.credit / 100,
      balance: cents / 100,
    };
  });
}

const isCostOfSales = (code: string) => /^5\d{3}$/.test(code);

const sumBalance = (rows: AccountBalance[]) =>
  rows.reduce((s, r) => s + Math.round(r.balance * 100), 0) / 100;

export interface Statements {
  revenueRows: AccountBalance[];
  costOfSalesRows: AccountBalance[];
  operatingExpenseRows: AccountBalance[];
  assetRows: AccountBalance[];
  liabilityRows: AccountBalance[];
  equityRows: AccountBalance[];
  totalRevenue: number;
  totalCostOfSales: number;
  totalExpenses: number;
  grossProfit: number;
  netProfit: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquityBase: number;
  /** equity plus the net profit not yet closed to equity */
  totalEquity: number;
}

export function statementsOf(balances: AccountBalance[]): Statements {
  const nonZero = (type: string, pick?: (code: string) => boolean) =>
    balances.filter((b) => b.type === type && b.balance !== 0 && (!pick || pick(b.code)));
  const revenueRows = nonZero("revenue");
  const costOfSalesRows = nonZero("expense", isCostOfSales);
  const operatingExpenseRows = nonZero("expense", (c) => !isCostOfSales(c));
  const assetRows = nonZero("asset");
  const liabilityRows = nonZero("liability");
  const equityRows = nonZero("equity");

  const totalRevenue = sumBalance(revenueRows);
  const totalCostOfSales = sumBalance(costOfSalesRows);
  const totalExpenses = sumBalance(operatingExpenseRows);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const grossProfit = r2(totalRevenue - totalCostOfSales);
  const netProfit = r2(grossProfit - totalExpenses);
  const totalEquityBase = sumBalance(equityRows);
  return {
    revenueRows,
    costOfSalesRows,
    operatingExpenseRows,
    assetRows,
    liabilityRows,
    equityRows,
    totalRevenue,
    totalCostOfSales,
    totalExpenses,
    grossProfit,
    netProfit,
    totalAssets: sumBalance(assetRows),
    totalLiabilities: sumBalance(liabilityRows),
    totalEquityBase,
    totalEquity: r2(totalEquityBase + netProfit),
  };
}
