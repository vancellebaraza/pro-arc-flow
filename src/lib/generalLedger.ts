// General Ledger report: pure functions, no React and no network, so the maths can be tested alone.
// All money is held in integer cents while summing, so totals never drift by floating point dust.
// Dates are plain YYYY-MM-DD strings (Nairobi calendar dates) and are compared as strings; they
// are never passed through Date/UTC, so a date can not shift by a day.

export type GlSource = "all" | "invoice" | "payment" | "bill" | "vendor_payment" | "manual";

export const GL_SOURCES: { key: GlSource; label: string }[] = [
  { key: "all", label: "All sources" },
  { key: "invoice", label: "Invoices" },
  { key: "payment", label: "Payments" },
  { key: "bill", label: "Bills" },
  { key: "vendor_payment", label: "Vendor payments" },
  { key: "manual", label: "Manual journals" },
];

// journal_entries.source_type values per filter (payments and vendor payments post per allocation).
const SOURCE_TYPES: Record<Exclude<GlSource, "all">, string[]> = {
  invoice: ["invoice"],
  payment: ["payment", "payment_allocation"],
  bill: ["bill"],
  vendor_payment: ["vendor_payment", "vendor_payment_allocation"],
  manual: ["manual"],
};

export interface GlAccount {
  id: string;
  code: string;
  name: string;
  type: string;
}

export interface GlLine {
  id: string;
  account_id: string;
  debit: number;
  credit: number;
  memo: string | null;
  entry_date: string;
  entry_created_at: string;
  reference: string | null;
  description: string;
  source_type: string | null;
  source_id: string | null;
}

export interface GlFilters {
  /** YYYY-MM-DD, or "" for no lower bound (opening balances are then 0). */
  from: string;
  /** YYYY-MM-DD inclusive, or "" for no upper bound. */
  to: string;
  /** Selected account ids; empty means every account. */
  accountIds: string[];
  text: string;
  source: GlSource;
  showInactive: boolean;
}

export interface GlRow {
  line: GlLine;
  /** cents */
  debit: number;
  credit: number;
  /** Running balance after this line, cents, debit positive. Counts every line, not only listed ones. */
  balance: number;
}

export interface GlBlock {
  account: GlAccount;
  /** cents, debit positive */
  opening: number;
  rows: GlRow[];
  /** cents: opening + all period debits - all period credits (true balance, ignores row filters) */
  closing: number;
  /** cents, totals of the listed rows */
  periodDebit: number;
  periodCredit: number;
}

export interface GlReport {
  blocks: GlBlock[];
  /** Totals of the listed rows, cents. */
  totals: { debit: number; credit: number };
  /** Every line in the period across all accounts, ignoring account/text/source filters. */
  ledgerCheck: { debit: number; credit: number };
  rowCount: number;
  rowsFiltered: boolean;
}

export const toCents = (n: unknown) => Math.round((Number(n) || 0) * 100);

function matchesSource(line: GlLine, source: GlSource) {
  if (source === "all") return true;
  return SOURCE_TYPES[source].includes(line.source_type ?? "");
}

function matchesText(line: GlLine, needle: string) {
  if (!needle) return true;
  return (
    line.description.toLowerCase().includes(needle) ||
    (line.reference ?? "").toLowerCase().includes(needle)
  );
}

/** Builds the whole report once. debit/credit on lines are cents. */
export function buildLedger(accounts: GlAccount[], lines: GlLine[], f: GlFilters): GlReport {
  const needle = f.text.trim().toLowerCase();
  const rowsFiltered = needle !== "" || f.source !== "all";
  const selected = f.accountIds.length > 0 ? new Set(f.accountIds) : null;

  const byAccount = new Map<string, GlLine[]>();
  const ledgerCheck = { debit: 0, credit: 0 };
  for (const l of lines) {
    const inPeriod = (!f.from || l.entry_date >= f.from) && (!f.to || l.entry_date <= f.to);
    if (inPeriod) {
      ledgerCheck.debit += l.debit;
      ledgerCheck.credit += l.credit;
    }
    const arr = byAccount.get(l.account_id);
    if (arr) arr.push(l);
    else byAccount.set(l.account_id, [l]);
  }

  const blocks: GlBlock[] = [];
  const totals = { debit: 0, credit: 0 };
  let rowCount = 0;

  const sortedAccounts = [...accounts].sort((a, b) =>
    a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
  );
  for (const account of sortedAccounts) {
    if (selected && !selected.has(account.id)) continue;
    const all = byAccount.get(account.id) ?? [];

    let opening = 0;
    const period: GlLine[] = [];
    for (const l of all) {
      if (f.from && l.entry_date < f.from) opening += l.debit - l.credit;
      else if (!f.to || l.entry_date <= f.to) period.push(l);
    }
    period.sort((a, b) =>
      a.entry_date !== b.entry_date
        ? a.entry_date < b.entry_date
          ? -1
          : 1
        : a.entry_created_at !== b.entry_created_at
          ? a.entry_created_at < b.entry_created_at
            ? -1
            : 1
          : a.id < b.id
            ? -1
            : a.id > b.id
              ? 1
              : 0,
    );

    let running = opening;
    const rows: GlRow[] = [];
    let periodDebit = 0;
    let periodCredit = 0;
    for (const l of period) {
      running += l.debit - l.credit;
      if (matchesSource(l, f.source) && matchesText(l, needle)) {
        rows.push({ line: l, debit: l.debit, credit: l.credit, balance: running });
        periodDebit += l.debit;
        periodCredit += l.credit;
      }
    }

    if (!f.showInactive) {
      // With row filters on, only accounts that have matching rows are interesting.
      const active = rowsFiltered ? rows.length > 0 : opening !== 0 || period.length > 0;
      if (!active) continue;
    }

    blocks.push({ account, opening, rows, closing: running, periodDebit, periodCredit });
    totals.debit += periodDebit;
    totals.credit += periodCredit;
    rowCount += rows.length;
  }

  return { blocks, totals, ledgerCheck, rowCount, rowsFiltered };
}

// ---------- formatting

export function money(cents: number, blankZero = false) {
  if (blankZero && cents === 0) return "";
  return (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** "133,284.00 Dr" / "50.00 Cr" / "0.00". */
export function balanceLabel(cents: number) {
  if (cents === 0) return "0.00";
  return `${money(Math.abs(cents))} ${cents > 0 ? "Dr" : "Cr"}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-07" -> "7 Nov 2026", by string parts (no Date, no time zone). */
export function formatDay(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function periodLabel(from: string, to: string) {
  if (!from && !to) return "All time";
  if (!from) return `Up to ${formatDay(to)}`;
  if (!to) return `From ${formatDay(from)}`;
  return `${formatDay(from)} to ${formatDay(to)}`;
}

// ---------- calendar dates (Nairobi)

export function nairobiToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const p2 = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

export function presetRange(
  preset: "this-month" | "last-month" | "this-year" | "all",
  today: string,
): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number);
  if (preset === "all") return { from: "", to: "" };
  if (preset === "this-year") return { from: `${y}-01-01`, to: today };
  if (preset === "this-month") return { from: `${y}-${p2(m)}-01`, to: today };
  const ly = m === 1 ? y - 1 : y;
  const lm = m === 1 ? 12 : m - 1;
  return { from: `${ly}-${p2(lm)}-01`, to: `${ly}-${p2(lm)}-${p2(daysIn(ly, lm))}` };
}

// ---------- CSV

const FORMULA_START = /^[=+\-@\t\r]/;
export function csvText(s: string | null | undefined) {
  const v = s ?? "";
  // Text starting with = + - @ would run as a formula in Excel, so it gets a leading quote mark.
  return `"${(FORMULA_START.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
}
export const csvNum = (cents: number) => (cents / 100).toFixed(2);

export const GL_CSV_HEADERS = [
  "Account code",
  "Account name",
  "Date",
  "Reference",
  "Description",
  "Source",
  "Debit",
  "Credit",
  "Running balance",
];

/** One flat table: opening row, listed lines, closing row for each account. No thousands commas. */
export function ledgerToCsv(report: GlReport, from: string): string {
  const out: string[] = [GL_CSV_HEADERS.map((h) => csvText(h)).join(",")];
  for (const b of report.blocks) {
    const head = [csvText(b.account.code), csvText(b.account.name)];
    out.push(
      [...head, csvText(from), csvText(""), csvText("Opening balance"), csvText(""), "", "", csvNum(b.opening)].join(
        ",",
      ),
    );
    for (const r of b.rows) {
      out.push(
        [
          ...head,
          csvText(r.line.entry_date),
          csvText(r.line.reference),
          csvText(r.line.description),
          csvText(r.line.source_type),
          r.debit ? csvNum(r.debit) : "",
          r.credit ? csvNum(r.credit) : "",
          csvNum(r.balance),
        ].join(","),
      );
    }
    out.push(
      [
        ...head,
        csvText(""),
        csvText(""),
        csvText("Closing balance"),
        csvText(""),
        csvNum(b.periodDebit),
        csvNum(b.periodCredit),
        csvNum(b.closing),
      ].join(","),
    );
  }
  return out.join("\r\n") + "\r\n";
}

export function ledgerFileName(ext: "csv" | "pdf" | "xlsx", from: string, to: string, today: string) {
  return `FusionPro-General-Ledger_${from || "start"}_to_${to || today}.${ext}`;
}
