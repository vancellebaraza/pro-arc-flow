// Sample-data checks for the Trial Balance (From date) and the itemised Profit & Loss maths.
// Run: npx esbuild scripts/check-report-maths.ts --bundle --platform=node --outfile=%TEMP%/check.cjs && node %TEMP%/check.cjs
import { balancesFor, statementsOf, type LedgerAccountInfo, type LedgerLine } from "../src/lib/reportSums";
import { buildTrialBalance } from "../src/lib/trialBalance";
import { buildPlItems, checkAccount, groupItemsByAccount, type PlRawLine } from "../src/lib/plDetail";

let failed = 0;
let passed = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) passed++;
  else {
    failed++;
    console.error(`FAIL: ${name} ${extra}`);
  }
}

// ---- deterministic pseudo-random sample ledger
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

const types = ["asset", "asset", "liability", "equity", "revenue", "expense", "expense", "expense"];
const accounts: LedgerAccountInfo[] = types.map((t, i) => ({
  id: `a${i}`,
  code: t === "expense" && i >= 6 ? `5${String(i).padStart(3, "0")}` : `${1000 + i * 100}`,
  name: `Account ${i}`,
  type: t,
  is_active: i !== 3, // one inactive account
}));

const dates: string[] = [];
for (let m = 1; m <= 12; m++) for (const d of [1, 15, 28]) dates.push(`2026-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);

const lines: LedgerLine[] = [];
for (let e = 0; e < 400; e++) {
  const date = pick(dates);
  const a = pick(accounts);
  let b = pick(accounts);
  while (b.id === a.id) b = pick(accounts);
  const cents = 1 + Math.floor(rnd() * 5_000_000); // up to 50,000.00
  lines.push({ account_id: a.id, entry_date: date, debit: cents, credit: 0 });
  lines.push({ account_id: b.id, entry_date: date, debit: 0, credit: cents });
}

// ---- 1. From empty: closing equals what the Trial Balance showed before (as at To)
const today = "2026-11-09";
{
  const old = balancesFor(accounts, lines, { to: today }).map((b) => {
    const net = Math.round((b.debit - b.credit + Number.EPSILON) * 100) / 100;
    return { id: b.id, isActive: b.isActive, net };
  });
  const oldShown = old.filter((r) => r.isActive || r.net !== 0);
  const tb = buildTrialBalance(accounts, lines, { from: "", to: today, showZero: true });
  check("From empty: same accounts shown as before", tb.rows.length === oldShown.length, `${tb.rows.length} vs ${oldShown.length}`);
  let same = true;
  for (const r of tb.rows) {
    const o = oldShown.find((x) => x.id === r.id);
    if (!o || Math.round(o.net * 100) !== r.closingNet) same = false;
    if (r.openingNet !== 0) same = false;
  }
  check("From empty: closing equals old net per account and opening is zero", same);
  const oldDr = oldShown.reduce((s, r) => s + (r.net > 0 ? Math.round(r.net * 100) : 0), 0);
  const oldCr = oldShown.reduce((s, r) => s + (r.net < 0 ? -Math.round(r.net * 100) : 0), 0);
  check("From empty: closing Dr/Cr totals equal old totals", tb.totals.closingDr === oldDr && tb.totals.closingCr === oldCr);
  check("From empty: all three checks balance", tb.checks.ok && tb.checks.opening === 0);
}

// ---- 2. With a From date: opening + debits - credits = closing; checks balance
for (const [from, to] of [["2026-03-01", "2026-06-30"], ["2026-07-01", ""], ["2026-01-01", "2026-01-31"], ["2026-12-01", "2026-12-31"]] as const) {
  const tb = buildTrialBalance(accounts, lines, { from, to, showZero: true });
  let eq = true;
  for (const r of tb.rows) if (r.openingNet + r.periodDebit - r.periodCredit !== r.closingNet) eq = false;
  check(`opening + debits - credits = closing (${from}..${to || "open"})`, eq);
  check(`all three checks balance (${from}..${to || "open"})`, tb.checks.ok, JSON.stringify(tb.checks));
  // closing at To equals the From-less closing at To (balances carry forward unchanged)
  const whole = buildTrialBalance(accounts, lines, { from: "", to, showZero: true });
  const wholeById = new Map(whole.rows.map((r) => [r.id, r.closingNet]));
  let carry = true;
  for (const r of tb.rows) if ((wholeById.get(r.id) ?? 0) !== r.closingNet) carry = false;
  check(`closing equals the no-From closing at the same To (${from}..${to || "open"})`, carry);
  // hidden accounts have no opening and no movement
  const shown = new Set(tb.rows.map((r) => r.id));
  const hiddenOk = accounts.every((a) => {
    if (shown.has(a.id)) return true;
    const own = lines.filter((l) => l.account_id === a.id);
    const open = own.filter((l) => l.entry_date < from).reduce((s, l) => s + l.debit - l.credit, 0);
    const mv = own.filter((l) => l.entry_date >= from && (!to || l.entry_date <= to)).length;
    return open === 0 && mv === 0;
  });
  check(`accounts with no opening and no movement are hidden (${from}..${to || "open"})`, hiddenOk);
}

// ---- 3. Date edges are inclusive, and compare as plain strings
{
  const acc: LedgerAccountInfo[] = [
    { id: "x", code: "1000", name: "X", type: "asset", is_active: true },
    { id: "y", code: "2000", name: "Y", type: "liability", is_active: true },
  ];
  const l = (d: string, c: number): LedgerLine[] => [
    { account_id: "x", entry_date: d, debit: c, credit: 0 },
    { account_id: "y", entry_date: d, debit: 0, credit: c },
  ];
  const ls = [...l("2026-04-30", 100), ...l("2026-05-01", 200), ...l("2026-05-31", 400), ...l("2026-06-01", 800)];
  const tb = buildTrialBalance(acc, ls, { from: "2026-05-01", to: "2026-05-31", showZero: true });
  const x = tb.rows.find((r) => r.id === "x")!;
  check("day before From goes to opening only", x.openingNet === 100);
  check("From date itself and To date itself are in the period", x.periodDebit === 600);
  check("day after To is excluded", x.closingNet === 700);
  check("edge sample balances", tb.checks.ok);
}

// ---- 4. An unbalanced ledger raises the right check
{
  const acc: LedgerAccountInfo[] = [{ id: "x", code: "1000", name: "X", type: "asset", is_active: true }];
  const ls: LedgerLine[] = [
    { account_id: "x", entry_date: "2026-01-10", debit: 500, credit: 0 },
    { account_id: "x", entry_date: "2026-03-10", debit: 300, credit: 0 },
  ];
  const tb = buildTrialBalance(acc, ls, { from: "2026-02-01", to: "", showZero: true });
  check("unbalanced opening is flagged", tb.checks.opening === 500);
  check("unbalanced period is flagged", tb.checks.period === 300);
  check("unbalanced closing is flagged", tb.checks.closing === 800);
  check("ok is false", !tb.checks.ok);
}

// ---- 5. P&L items add up to account totals
{
  const expenseAccounts = accounts.filter((a) => a.type === "expense");
  const raw: PlRawLine[] = [];
  let n = 0;
  for (const l of lines) {
    if (!expenseAccounts.some((a) => a.id === l.account_id)) continue;
    const isBill = n % 3 === 0;
    raw.push({
      id: `l${String(n).padStart(5, "0")}`,
      account_id: l.account_id,
      debit: l.debit,
      credit: l.credit,
      entry_date: l.entry_date,
      entry_description: isBill ? null : "Manual journal",
      entry_reference: isBill ? null : `JE-${n}`,
      source_type: isBill ? "bill" : "manual",
      source_id: isBill ? `b${n % 4}` : null,
      memo: null,
    });
    n++;
  }
  const items = buildPlItems(raw, {
    bills: new Map([0, 1, 2, 3].map((i) => [`b${i}`, { id: `b${i}`, bill_number: `BILL-${i}`, description: `Bill ${i} work`, vendor_id: i === 3 ? null : `v${i}`, project_id: i === 2 ? null : `p${i}` }])),
    vendorNames: new Map([["v0", "Vendor Zero"], ["v1", "Vendor One"], ["v2", "Vendor Two"]]),
    jobNumbers: new Map([["p0", "JOB-0"], ["p1", "JOB-1"], ["p3", "JOB-3"]]),
  });
  const billItem = items.find((i) => i.reference === "BILL-0")!;
  check("bill item shows vendor, bill number and job number", billItem.vendor === "Vendor Zero" && billItem.jobNumber === "JOB-0" && billItem.description === "Bill 0 work");
  const noVendor = items.find((i) => i.reference === "BILL-3")!;
  check("missing vendor/project are blank, not 'null'", noVendor.vendor === "" && noVendor.jobNumber === "JOB-3");
  const manual = items.find((i) => i.reference.startsWith("JE-"))!;
  check("manual item shows the journal description", manual.description === "Manual journal" && manual.vendor === "");

  for (const range of [{ from: "", to: "" }, { from: "2026-03-01", to: "2026-08-31" }, { from: "2026-05-15", to: "2026-05-15" }]) {
    const bal = balancesFor(accounts, lines, range);
    const st = statementsOf(bal);
    const grouped = groupItemsByAccount(items, range);
    let allOk = true;
    for (const r of [...st.costOfSalesRows, ...st.operatingExpenseRows]) {
      const c = checkAccount(r.balance, grouped.get(r.id));
      if (!c.ok) allOk = false;
    }
    check(`item sums equal account totals (${range.from || "start"}..${range.to || "end"})`, allOk);
    const listedTotal = [...grouped.values()].flat().reduce((s, i) => s + i.amount, 0);
    check(`items total equals Total Cost of Sales + Total Expenses (${range.from || "start"}..${range.to || "end"})`,
      listedTotal === Math.round((st.totalCostOfSales + st.totalExpenses) * 100));
  }

  // reversal shows negative and keeps the total right
  const rev: PlRawLine[] = [
    { id: "r1", account_id: "e", debit: 10000, credit: 0, entry_date: "2026-02-01", entry_description: "Bill", entry_reference: null, source_type: "manual", source_id: null, memo: null },
    { id: "r2", account_id: "e", debit: 0, credit: 10000, entry_date: "2026-02-02", entry_description: "Reversal", entry_reference: null, source_type: "manual", source_id: null, memo: null },
    { id: "r3", account_id: "e", debit: 7500, credit: 0, entry_date: "2026-02-02", entry_description: "Edit", entry_reference: null, source_type: "manual", source_id: null, memo: null },
  ];
  const ritems = buildPlItems(rev, { bills: new Map(), vendorNames: new Map(), jobNumbers: new Map() });
  check("reversal is a negative amount", ritems[1].amount === -10000);
  const rgroup = groupItemsByAccount(ritems, { from: "2026-02-01", to: "2026-02-02" });
  check("reversal + edit still add up to the account total (75.00)", checkAccount(75, rgroup.get("e")).ok);
  check("a wrong total is caught", !checkAccount(75.01, rgroup.get("e")).ok);
  const edge = groupItemsByAccount(ritems, { from: "2026-02-02", to: "2026-02-02" });
  check("date edges are inclusive for items", edge.get("e")?.length === 2);
  check("items sorted by date then line id", rgroup.get("e")!.map((i) => i.lineId).join() === "r1,r2,r3");
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
