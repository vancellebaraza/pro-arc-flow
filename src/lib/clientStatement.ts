// Customer statement: one date-ordered table of charges (invoices) and payments, a running
// balance, totals and an aged analysis. Pure arithmetic is in buildStatement (no database calls),
// so it can be checked on its own. Money is in KES and every sum is done in cents.
import { supabase } from "@/integrations/supabase/client";
import { inChunks } from "@/lib/accounting";
import { errorMessage } from "@/lib/errorMessage";
import { formatDay } from "@/lib/generalLedger";
import { kes } from "@/lib/projectPnl";
import { toCsv, type CsvCell } from "@/lib/csv";

export interface StmtInvoice {
  id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string | null;
  total: number;
  project_title: string | null;
  job_number: string | null;
}

export interface StmtAllocation {
  invoice_id: string;
  payment_id: string;
  amount_applied: number;
  received_date: string;
  method: string | null;
  reference: string | null;
}

/** A manual journal entry tied to an invoice, as far as it moves Accounts Receivable (1100). */
export interface StmtAdjustment {
  id: string;
  invoice_id: string;
  entry_date: string;
  reference: string | null;
  description: string;
  /** Net on 1100: positive = debit (charge), negative = credit (payment side). */
  amount: number;
}

export interface StmtRow {
  kind: "charge" | "payment";
  date: string;
  txn: string;
  details: string;
  charge: number;
  payment: number;
  balance: number;
}

export interface AgedAnalysis {
  asAt: string;
  lastPaymentDate: string | null;
  lastPaymentAgo: string | null;
  total: number;
  b0_30: number;
  b31_60: number;
  b61_90: number;
  b90plus: number;
}

export interface Statement {
  from: string;
  to: string;
  opening: number;
  rows: StmtRow[];
  charges: number;
  payments: number;
  balanceDue: number;
  aged: AgedAnalysis;
}

const c = (n: number) => Math.round(n * 100); // KES -> cents
const k = (cents: number) => cents / 100;

const parse = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
};
const dayNumber = (iso: string) => {
  const { y, m, d } = parse(iso);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
};
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

/** "2 Mo(s) 5 D(s) ago" between two calendar dates, or "Today". */
export function agoText(from: string, to: string): string {
  const a = parse(from);
  const b = parse(to);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  let days = b.d - a.d;
  if (days < 0) {
    months -= 1;
    const prevMonth = b.m === 1 ? 12 : b.m - 1;
    const prevYear = b.m === 1 ? b.y - 1 : b.y;
    days += daysInMonth(prevYear, prevMonth);
  }
  if (months <= 0 && days <= 0) return "Today";
  return `${Math.max(months, 0)} Mo(s) ${days} D(s) ago`;
}

export function buildStatement(
  invoices: StmtInvoice[],
  allocs: StmtAllocation[],
  range: { from: string; to: string },
  today: string,
  adjustments: StmtAdjustment[] = [],
): Statement {
  const asAt = range.to || today;
  const invNo = new Map(invoices.map((i) => [i.id, i.invoice_number]));

  // Payments: the part of each payment applied to this client's invoices.
  const byPayment = new Map<
    string,
    { date: string; method: string | null; reference: string | null; cents: number; invoices: Set<string> }
  >();
  for (const a of allocs) {
    const p = byPayment.get(a.payment_id) ?? {
      date: a.received_date,
      method: a.method,
      reference: a.reference,
      cents: 0,
      invoices: new Set<string>(),
    };
    p.cents += c(a.amount_applied);
    const no = invNo.get(a.invoice_id);
    if (no) p.invoices.add(no);
    byPayment.set(a.payment_id, p);
  }

  type Raw = Omit<StmtRow, "balance"> & { chargeC: number; paymentC: number; order: number };
  const raw: Raw[] = [];
  for (const i of invoices) {
    const title = [i.project_title, i.job_number ? `(${i.job_number})` : ""].filter(Boolean).join(" ");
    raw.push({
      kind: "charge",
      date: i.issue_date,
      txn: i.invoice_number,
      details: title || "Invoice",
      charge: 0,
      payment: 0,
      chargeC: c(i.total),
      paymentC: 0,
      order: 0,
    });
  }
  for (const [id, p] of byPayment) {
    if (p.cents === 0) continue;
    const applied = [...p.invoices].sort().join(", ");
    raw.push({
      kind: "payment",
      date: p.date,
      txn: p.reference?.trim() || `PMT-${id.slice(0, 6).toUpperCase()}`,
      details: `Payment received${p.method ? ` – ${p.method}` : ""}${applied ? `, applied to ${applied}` : ""}`,
      charge: 0,
      payment: 0,
      chargeC: 0,
      paymentC: p.cents,
      order: 2,
    });
  }
  for (const a of adjustments) {
    const cents = c(a.amount);
    if (cents === 0) continue;
    // A reversal's reference is an internal id, so it gets a short number like an unreferenced one.
    const ref = a.reference?.startsWith("REV:") ? "" : a.reference?.trim();
    raw.push({
      kind: cents > 0 ? "charge" : "payment",
      date: a.entry_date,
      txn: ref || `JNL-${a.id.slice(0, 6).toUpperCase()}`,
      details: `Adjustment – ${a.description}`,
      charge: 0,
      payment: 0,
      chargeC: Math.max(cents, 0),
      paymentC: Math.max(-cents, 0),
      order: 1,
    });
  }
  // Oldest first; on the same day: invoices, then adjustments, then payments.
  raw.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.txn.localeCompare(b.txn));

  let openingC = 0;
  for (const r of raw) if (range.from && r.date < range.from) openingC += r.chargeC - r.paymentC;

  let run = openingC;
  let chargesC = 0;
  let paymentsC = 0;
  const rows: StmtRow[] = [];
  for (const r of raw) {
    if (range.from && r.date < range.from) continue;
    if (range.to && r.date > range.to) continue;
    run += r.chargeC - r.paymentC;
    chargesC += r.chargeC;
    paymentsC += r.paymentC;
    rows.push({
      kind: r.kind,
      date: r.date,
      txn: r.txn,
      details: r.details,
      charge: k(r.chargeC),
      payment: k(r.paymentC),
      balance: k(run),
    });
  }

  // Aged analysis: each invoice's unpaid balance as at the end date, by days past its due date.
  const paidByInvoice = new Map<string, number>();
  let lastPayment: string | null = null;
  for (const a of allocs) {
    if (a.received_date > asAt) continue;
    paidByInvoice.set(a.invoice_id, (paidByInvoice.get(a.invoice_id) ?? 0) + c(a.amount_applied));
    if (!lastPayment || a.received_date > lastPayment) lastPayment = a.received_date;
  }
  const adjByInvoice = new Map<string, number>();
  for (const a of adjustments) {
    if (a.entry_date > asAt) continue;
    adjByInvoice.set(a.invoice_id, (adjByInvoice.get(a.invoice_id) ?? 0) + c(a.amount));
  }
  const buckets = [0, 0, 0, 0];
  for (const i of invoices) {
    if (i.issue_date > asAt) continue;
    const unpaid =
      c(i.total) + (adjByInvoice.get(i.id) ?? 0) - (paidByInvoice.get(i.id) ?? 0);
    if (unpaid <= 0) continue;
    const late = dayNumber(asAt) - dayNumber(i.due_date ?? i.issue_date);
    buckets[late <= 30 ? 0 : late <= 60 ? 1 : late <= 90 ? 2 : 3] += unpaid;
  }
  const aged: AgedAnalysis = {
    asAt,
    lastPaymentDate: lastPayment,
    lastPaymentAgo: lastPayment ? agoText(lastPayment, asAt) : null,
    total: k(buckets.reduce((s, v) => s + v, 0)),
    b0_30: k(buckets[0]),
    b31_60: k(buckets[1]),
    b61_90: k(buckets[2]),
    b90plus: k(buckets[3]),
  };

  return {
    from: range.from,
    to: range.to,
    opening: k(openingC),
    rows,
    charges: k(chargesC),
    payments: k(paymentsC),
    balanceDue: k(run),
    aged,
  };
}

/** Everything the statement needs for one client. Draft and void invoices are not charges. */
export async function loadStatementData(
  clientId: string,
): Promise<{ invoices: StmtInvoice[]; allocs: StmtAllocation[]; adjustments: StmtAdjustment[] }> {
  const { data, error } = await supabase
    .from("invoices")
    .select("id,invoice_number,issue_date,due_date,total,project_title,job_number,status")
    .eq("client_id", clientId)
    .in("status", ["sent", "partially_paid", "paid"])
    .order("issue_date");
  if (error) throw new Error(errorMessage(error, "Could not load the client's invoices."));
  const invoices: StmtInvoice[] = (data ?? []).map((i) => ({
    id: i.id,
    invoice_number: i.invoice_number,
    issue_date: i.issue_date,
    due_date: i.due_date,
    total: Number(i.total) || 0,
    project_title: i.project_title,
    job_number: i.job_number,
  }));

  const rows = await inChunks(invoices.map((i) => i.id), (ids) =>
    supabase
      .from("payment_allocations")
      .select("invoice_id,payment_id,amount_applied,payments!inner(received_date,method,reference,voided_at)")
      .is("payments.voided_at", null)
      .in("invoice_id", ids),
  );
  const allocs: StmtAllocation[] = rows.map((a) => {
    const p = a.payments as unknown as { received_date: string; method: string | null; reference: string | null };
    return {
      invoice_id: a.invoice_id,
      payment_id: a.payment_id,
      amount_applied: Number(a.amount_applied) || 0,
      received_date: p.received_date,
      method: p.method,
      reference: p.reference,
    };
  });
  const entries = await inChunks<{
    id: string;
    invoice_id: string;
    entry_date: string;
    reference: string | null;
    description: string;
    journal_lines: {
      debit: number | string;
      credit: number | string;
      accounts: { code: string } | null;
    }[];
  }>(
    invoices.map((i) => i.id),
    (ids) =>
      supabase
        .from("journal_entries")
        .select("id,invoice_id,entry_date,reference,description,journal_lines(debit,credit,accounts(code))")
        .eq("source_type", "manual")
        .in("invoice_id", ids) as never,
  );
  const adjustments: StmtAdjustment[] = entries.map((e) => ({
    id: e.id,
    invoice_id: e.invoice_id,
    entry_date: e.entry_date,
    reference: e.reference,
    description: e.description,
    // Only Accounts Receivable lines count; an entry without one nets to zero and shows no row.
    amount: k(
      e.journal_lines
        .filter((l) => l.accounts?.code === "1100")
        .reduce((s, l) => s + c(Number(l.debit) || 0) - c(Number(l.credit) || 0), 0),
    ),
  }));
  return { invoices, allocs, adjustments };
}

export function statementCsv(s: Statement): string {
  const body: CsvCell[][] = [
    [s.from ? formatDay(s.from) : "", "", "Opening Balance", "", "", s.opening],
    ...s.rows.map((r): CsvCell[] => [
      r.date,
      r.txn,
      r.details,
      r.kind === "charge" ? r.charge : "",
      r.kind === "payment" ? r.payment : "",
      r.balance,
    ]),
    ["", "", "Totals", s.charges, s.payments, ""],
    ["", "", "BALANCE DUE", "", "", s.balanceDue],
    [],
    ["", "", `Aged analysis as at ${s.aged.asAt}`],
    ["", "", "Last payment date", s.aged.lastPaymentDate ?? "", s.aged.lastPaymentAgo ?? ""],
    ["", "", "Total due", s.aged.total],
    ["", "", "0-30 days", s.aged.b0_30],
    ["", "", "31-60 days", s.aged.b31_60],
    ["", "", "61-90 days", s.aged.b61_90],
    ["", "", "Over 90 days", s.aged.b90plus],
  ];
  return toCsv(["DATE", "TXN NO.", "DETAILS", "CHARGES", "PAYMENTS", "R. BALANCE"], body);
}

export const periodText = (from: string, to: string) =>
  !from && !to ? "All time" : `${from ? formatDay(from) : "Start"} to ${to ? formatDay(to) : "date"}`;

export { kes };
