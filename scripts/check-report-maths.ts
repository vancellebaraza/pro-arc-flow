// Sample-data checks for the Trial Balance (From date) and the itemised Profit & Loss maths.
// Run: npx esbuild scripts/check-report-maths.ts --bundle --platform=node --outfile=%TEMP%/check.cjs && node %TEMP%/check.cjs
import { balancesFor, statementsOf, type LedgerAccountInfo, type LedgerLine } from "../src/lib/reportSums";
import { matchesInvoiceSearch } from "../src/lib/invoiceSearch";
import { buildTrialBalance } from "../src/lib/trialBalance";

// The ORIGINAL Trial Balance calculation, copied from main before this branch, for comparison.
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
function originalTrialBalance(accs: LedgerAccountInfo[], ls: LedgerLine[], asAt: string, showZero: boolean) {
  const rows = balancesFor(accs, ls, { to: asAt })
    .map((b) => {
      const net = round2(b.debit - b.credit);
      return { id: b.id, code: b.code, name: b.name, debit: net > 0 ? net : 0, credit: net < 0 ? Math.abs(net) : 0, net, isActive: b.isActive };
    })
    .filter((r) => (r.isActive || r.net !== 0) && (showZero || r.net !== 0));
  const totals = rows.reduce((acc, b) => ({ debit: round2(acc.debit + b.debit), credit: round2(acc.credit + b.credit) }), { debit: 0, credit: 0 });
  return { rows, totals, diff: round2(totals.debit - totals.credit) };
}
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

// ---- 1. From empty: identical to the original Trial Balance, row by row
const today = "2026-11-09";
for (const showZero of [true, false]) {
  for (const asAt of [today, "2026-06-30", "2026-01-01", "2025-12-31", ""]) {
    const old = originalTrialBalance(accounts, lines, asAt, showZero);
    const now = buildTrialBalance(accounts, lines, { from: "", to: asAt }, showZero);
    check(`From empty equals the original (showZero=${showZero}, to=${asAt || "open"}): rows`, JSON.stringify(now.rows) === JSON.stringify(old.rows));
    check(`From empty equals the original (showZero=${showZero}, to=${asAt || "open"}): totals and diff`, JSON.stringify(now.totals) === JSON.stringify(old.totals) && now.diff === old.diff);
    check(`From empty balances (showZero=${showZero}, to=${asAt || "open"})`, now.diff === 0);
  }
}

// ---- 2. From set: only lines From..To count, totals still balance
for (const [from, to] of [["2026-03-01", "2026-06-30"], ["2026-07-01", ""], ["2026-01-01", "2026-01-31"], ["2026-12-01", "2026-12-31"], ["2026-05-15", "2026-05-15"]] as const) {
  const tb = buildTrialBalance(accounts, lines, { from, to }, true);
  check(`From set balances (${from}..${to || "open"})`, tb.diff === 0, `diff ${tb.diff}`);
  // each net equals debit minus credit of that account's lines inside the range, in integer cents
  let netsOk = true;
  for (const r of tb.rows) {
    const own = lines.filter((l) => l.account_id === r.id && l.entry_date >= from && (!to || l.entry_date <= to));
    const cents = own.reduce((sum, l) => sum + l.debit - l.credit, 0);
    if (Math.round(r.net * 100) !== cents) netsOk = false;
    // positive in Debit, negative in Credit
    if (cents > 0 && !(Math.round(r.debit * 100) === cents && r.credit === 0)) netsOk = false;
    if (cents < 0 && !(Math.round(r.credit * 100) === -cents && r.debit === 0)) netsOk = false;
  }
  check(`From set: net per account uses only lines in the range (${from}..${to || "open"})`, netsOk);
  const hidden = buildTrialBalance(accounts, lines, { from, to }, false);
  check(`From set: zero-balance accounts are hidden when the switch is off (${from}..${to || "open"})`, hidden.rows.every((r) => r.net !== 0) && hidden.diff === 0);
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
  const tb = buildTrialBalance(acc, ls, { from: "2026-05-01", to: "2026-05-31" }, true);
  const x = tb.rows.find((r) => r.id === "x")!;
  check("From and To dates themselves are included; the day before From and after To are not", Math.round(x.net * 100) === 600);
  check("edge sample balances", tb.diff === 0);
}

// ---- 4. An unbalanced ledger is flagged
{
  const acc: LedgerAccountInfo[] = [{ id: "x", code: "1000", name: "X", type: "asset", is_active: true }];
  const ls: LedgerLine[] = [{ account_id: "x", entry_date: "2026-03-10", debit: 300, credit: 0 }];
  const tb = buildTrialBalance(acc, ls, { from: "2026-02-01", to: "" }, true);
  check("unbalanced ledger shows a non-zero difference (debits exceed credits)", tb.diff === 3);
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

// ---- 6. Pending quotations are found by the invoices search (job no., title, location, client, quote no.)
{
  const pending = { invoice_number: "Q-0042", total: 11600, job_number: "JOB-117", project_title: "Roof repair", site_location: "Syokimau, Mombasa Rd", client_name: "Acme Ltd" };
  check("search finds a pending quotation by job number", matchesInvoiceSearch(pending, "job-117"));
  check("search finds a pending quotation by title", matchesInvoiceSearch(pending, "roof"));
  check("search finds a pending quotation by location", matchesInvoiceSearch(pending, "syokimau"));
  check("search finds a pending quotation by client", matchesInvoiceSearch(pending, "acme"));
  check("search finds a pending quotation by quotation number", matchesInvoiceSearch(pending, "q-0042"));
  check("every word must match", !matchesInvoiceSearch(pending, "roof nairobi"));
  check("missing fields (null) do not break search", matchesInvoiceSearch({ invoice_number: "", total: 0, job_number: null, project_title: null, site_location: null, client_name: null }, ""));
  check("null fields never match the text 'null'", !matchesInvoiceSearch({ invoice_number: "", total: 0, job_number: null, project_title: null, site_location: null, client_name: null }, "null"));
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
