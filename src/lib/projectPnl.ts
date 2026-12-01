// Project P&L report. Every figure comes from the database (RPCs project_pnl_summary and
// project_pnl); the browser only filters, sums the visible rows for the totals line, and formats.
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errorMessage";
import { type CsvCell, toCsv } from "@/lib/csv";
import { vendorLabel } from "@/lib/pettyCash";

export interface PnlSummaryRow {
  project_id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
  status: string | null;
  revenue: number;
  costs: number;
  pending_costs: number;
  profit: number;
  margin_pct: number | null;
  received: number;
  paid_out: number;
  cash_position: number;
}

export interface PnlInvoice {
  /** Invoice id from the RPC; used to find the payments received against it. */
  id: string;
  invoice_number: string;
  issue_date: string;
  status: string;
  subtotal: number;
  vat: number;
  total: number;
  received: number;
}

export interface PnlBill {
  id: string;
  /** Petty cash bills only: who was paid. Read from bills.payee_name, not from the RPC. */
  payee_name: string | null;
  vendor_is_petty: boolean;
  bill_number: string | null;
  bill_date: string;
  description: string | null;
  vendor: string | null;
  expense_account: string | null;
  status: string;
  amount: number;
  paid: number;
  invoice_number: string | null;
}

/** A manual journal entry tied to the project. */
export interface PnlAdjustment {
  entry_date: string;
  reference: string | null;
  description: string;
  invoice_number: string | null;
  lines: { account: string; debit: number; credit: number; memo: string | null }[];
}

export interface PnlDetail {
  project: {
    id: string;
    job_number: string | null;
    title: string | null;
    location: string | null;
    status: string | null;
    on_hold: boolean;
  };
  revenue: number;
  vat: number;
  invoiced_total: number;
  received: number;
  receivable: number;
  costs: number;
  pending_costs: number;
  paid_out: number;
  payable: number;
  profit: number;
  margin_pct: number | null;
  cash_position: number;
  /** Revenue from invoices alone; revenue = this plus revenue_adjustments. */
  invoiced_revenue: number;
  revenue_adjustments: number;
  cost_adjustments: number;
  receivable_adjustments: number;
  adjustments: PnlAdjustment[];
  invoices: PnlInvoice[];
  bills: PnlBill[];
}

export interface PnlLine {
  /** Quotation item id, "labour" or "other". */
  line_key: string;
  description: string;
  quoted: number;
  engineer_actual: number | null;
  actual: number;
  profit: number;
  sort_order: number;
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{
  data: unknown;
  error: { message: string } | null;
}>;
const rpc = (fn: string, args: Record<string, unknown>) =>
  (supabase as unknown as { rpc: Rpc }).rpc(fn, args);

const num = (v: unknown) => Number(v) || 0;
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Overview rows for projects, dated From to To (empty = no limit). */
export async function loadPnlSummary(from: string, to: string): Promise<PnlSummaryRow[]> {
  const { data, error } = await rpc("project_pnl_summary", {
    p_from: from || null,
    p_to: to || null,
  });
  if (error) throw new Error(errorMessage(error, "Could not load the project P&L."));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    project_id: String(r.project_id),
    job_number: (r.job_number as string | null) ?? null,
    title: (r.title as string | null) ?? null,
    location: (r.location as string | null) ?? null,
    status: (r.status as string | null) ?? null,
    revenue: num(r.revenue),
    costs: num(r.costs),
    pending_costs: num(r.pending_costs),
    profit: num(r.profit),
    margin_pct: numOrNull(r.margin_pct),
    received: num(r.received),
    paid_out: num(r.paid_out),
    cash_position: num(r.cash_position),
  }));
}

export interface QuoteSection {
  section_id: string;
  title: string;
  quoted: number;
  sort_order: number;
}

/** A project's quotation sections (a heading with its lines, or a standalone line), from the database. */
export async function loadQuoteSections(projectId: string): Promise<QuoteSection[]> {
  const { data, error } = await rpc("project_quote_sections", { p_project_id: projectId });
  if (error) throw new Error(errorMessage(error, "Could not load the quotation sections."));
  return ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({
      section_id: String(r.section_id),
      title: String(r.title ?? ""),
      quoted: num(r.quoted),
      sort_order: num(r.sort_order),
    }))
    .sort((a, b) => a.sort_order - b.sort_order);
}

/** Quoted vs actual per quotation section, from the database. */
export async function loadPnlLines(projectId: string): Promise<PnlLine[]> {
  const { data, error } = await rpc("project_pnl_lines", { p_project_id: projectId });
  if (error) throw new Error(errorMessage(error, "Could not load quoted vs actual."));
  return ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({
      line_key: String(r.line_key),
      description: String(r.description ?? ""),
      quoted: num(r.quoted),
      engineer_actual: numOrNull(r.engineer_actual),
      actual: num(r.actual),
      profit: num(r.profit),
      sort_order: num(r.sort_order),
    }))
    .sort((a, b) => a.sort_order - b.sort_order);
}

/** Totals for the quoted vs actual table. Engineer's actual is blank when no line has one. */
export function lineTotals(lines: PnlLine[]) {
  const sum = (f: (l: PnlLine) => number) => Math.round((lines.reduce((s, l) => s + f(l), 0) + Number.EPSILON) * 100) / 100;
  const eng = lines.filter((l) => l.engineer_actual !== null);
  return {
    quoted: sum((l) => l.quoted),
    actual: sum((l) => l.actual),
    profit: sum((l) => l.profit),
    engineer_actual: eng.length === 0 ? null : Math.round((eng.reduce((s, l) => s + (l.engineer_actual ?? 0), 0) + Number.EPSILON) * 100) / 100,
  };
}

/** Full P&L for one project. */
export async function loadPnlDetail(projectId: string): Promise<PnlDetail> {
  const { data, error } = await rpc("project_pnl", { p_project_id: projectId });
  if (error) throw new Error(errorMessage(error, "Could not load this project's P&L."));
  const d = (data ?? null) as Record<string, unknown> | null;
  if (!d || !d.project) throw new Error("Project not found.");
  const p = d.project as Record<string, unknown>;
  const rawBills = (d.bills ?? []) as Record<string, unknown>[];
  // The RPC gives the vendor name only. Petty cash payee names are matched on bill id here.
  const extra = new Map<string, { payee: string | null; petty: boolean }>();
  const ids = rawBills.map((b) => String(b.id)).filter(Boolean);
  if (ids.length > 0) {
    const { data: rows } = await supabase
      .from("bills")
      .select("id,payee_name,vendors(is_petty_cash)")
      .in("id", ids);
    for (const r of rows ?? []) {
      extra.set(r.id, {
        payee: (r.payee_name as string | null) ?? null,
        petty: !!(r.vendors as unknown as { is_petty_cash: boolean } | null)?.is_petty_cash,
      });
    }
  }
  return {
    project: {
      id: String(p.id),
      job_number: (p.job_number as string | null) ?? null,
      title: (p.title as string | null) ?? null,
      location: (p.location as string | null) ?? null,
      status: (p.status as string | null) ?? null,
      on_hold: Boolean(p.on_hold),
    },
    revenue: num(d.revenue),
    vat: num(d.vat),
    invoiced_total: num(d.invoiced_total),
    received: num(d.received),
    receivable: num(d.receivable),
    costs: num(d.costs),
    pending_costs: num(d.pending_costs),
    paid_out: num(d.paid_out),
    payable: num(d.payable),
    profit: num(d.profit),
    margin_pct: numOrNull(d.margin_pct),
    cash_position: num(d.cash_position),
    invoiced_revenue: num(d.invoiced_revenue),
    revenue_adjustments: num(d.revenue_adjustments),
    cost_adjustments: num(d.cost_adjustments),
    receivable_adjustments: num(d.receivable_adjustments),
    adjustments: ((d.adjustments ?? []) as Record<string, unknown>[]).map((a) => ({
      entry_date: String(a.entry_date ?? ""),
      reference: (a.reference as string | null) ?? null,
      description: String(a.description ?? ""),
      invoice_number: (a.invoice_number as string | null) ?? null,
      lines: ((a.lines ?? []) as Record<string, unknown>[])
        .map((l) => ({
          account: String(l.account ?? ""),
          debit: num(l.debit),
          credit: num(l.credit),
          memo: (l.memo as string | null) ?? null,
        }))
        // Debits first, as a journal is written.
        .sort((x, y) => y.debit - x.debit),
    })),
    invoices: ((d.invoices ?? []) as Record<string, unknown>[]).map((i) => ({
      id: String(i.id ?? ""),
      invoice_number: String(i.invoice_number ?? ""),
      issue_date: String(i.issue_date ?? ""),
      status: String(i.status ?? ""),
      subtotal: num(i.subtotal),
      vat: num(i.vat),
      total: num(i.total),
      received: num(i.received),
    })),
    bills: rawBills.map((b) => ({
      id: String(b.id),
      payee_name: extra.get(String(b.id))?.payee ?? null,
      vendor_is_petty: extra.get(String(b.id))?.petty ?? false,
      bill_number: (b.bill_number as string | null) ?? null,
      bill_date: String(b.bill_date ?? ""),
      description: (b.description as string | null) ?? null,
      vendor: vendorLabel((b.vendor as string | null) ?? null, extra.get(String(b.id))?.petty, extra.get(String(b.id))?.payee),
      expense_account: (b.expense_account as string | null) ?? null,
      status: String(b.status ?? ""),
      amount: num(b.amount),
      paid: num(b.paid),
      invoice_number: (b.invoice_number as string | null) ?? null,
    })),
  };
}

// ---------- formatting (amounts are KES, not cents)

/** 1234.5 -> "1,234.50"; negatives keep the minus sign. */
export function kes(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Margin as "100.00%", or "—" when there is no revenue. */
export function marginText(m: number | null): string {
  return m === null ? "—" : `${m.toFixed(2)}%`;
}

export const statusText = (s: string | null) => (s ? s.replace(/_/g, " ") : "—");

/**
 * The two parts of revenue when journal entries have changed it, else null. Pass an ASCII minus
 * for PDFs: their built-in font has no "−".
 */
export function revenueSplit(d: PnlDetail, minus = "−"): [string, string] | null {
  if (!d.revenue_adjustments) return null;
  const sign = d.revenue_adjustments < 0 ? minus : "+";
  return [`Invoiced ${kes(d.invoiced_revenue)}`, `adjustments ${sign}${kes(Math.abs(d.revenue_adjustments))}`];
}

export const profitRule = (d: PnlDetail) =>
  `Profit = invoices before VAT minus approved bills${
    d.adjustments.length > 0 ? ", including journal adjustments" : ""
  }. Draft bills are shown as pending.`;

/** Debit and credit totals across all adjustment lines. */
export function adjustmentTotals(adjustments: PnlAdjustment[]) {
  const lines = adjustments.flatMap((a) => a.lines);
  const sum = (f: (l: (typeof lines)[number]) => number) =>
    lines.reduce((s, l) => s + Math.round(f(l) * 100), 0) / 100;
  return { debit: sum((l) => l.debit), credit: sum((l) => l.credit) };
}

// ---------- overview filtering and totals

export type PnlFilter = "all" | "profit" | "loss";

export function filterSummary(rows: PnlSummaryRow[], text: string, filter: PnlFilter): PnlSummaryRow[] {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (filter === "profit" && !(r.profit > 0)) return false;
    if (filter === "loss" && !(r.profit < 0)) return false;
    if (words.length === 0) return true;
    const hay = [r.job_number, r.title, r.location, r.status].map((v) => (v ?? "").toLowerCase()).join("\n");
    return words.every((w) => hay.includes(w));
  });
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Totals of the rows shown. The margin is recomputed from those totals (null when no revenue). */
export function totalsOf(rows: PnlSummaryRow[]) {
  const sum = (f: (r: PnlSummaryRow) => number) => r2(rows.reduce((s, r) => s + f(r), 0));
  const revenue = sum((r) => r.revenue);
  const profit = sum((r) => r.profit);
  return {
    revenue,
    costs: sum((r) => r.costs),
    pending_costs: sum((r) => r.pending_costs),
    profit,
    margin_pct: revenue === 0 ? null : r2((profit / revenue) * 100),
    received: sum((r) => r.received),
    paid_out: sum((r) => r.paid_out),
    cash_position: sum((r) => r.cash_position),
  };
}

export function summaryCsv(rows: PnlSummaryRow[], period: string): string {
  const t = totalsOf(rows);
  const body: CsvCell[][] = rows.map((r) => [
    r.job_number,
    r.title,
    r.location,
    statusText(r.status),
    r2(r.revenue),
    r2(r.costs),
    r2(r.pending_costs),
    r2(r.profit),
    r.margin_pct === null ? "" : r.margin_pct.toFixed(2),
    r2(r.received),
    r2(r.paid_out),
    r2(r.cash_position),
  ]);
  body.push([
    "",
    "Total",
    "",
    "",
    t.revenue,
    t.costs,
    t.pending_costs,
    t.profit,
    t.margin_pct === null ? "" : t.margin_pct.toFixed(2),
    t.received,
    t.paid_out,
    t.cash_position,
  ]);
  body.push([`Period: ${period}`]);
  return toCsv(
    [
      "Job number",
      "Project",
      "Location",
      "Status",
      "Revenue (before VAT)",
      "Costs",
      "Pending costs",
      "Profit",
      "Margin %",
      "Received",
      "Paid out",
      "Cash position",
    ],
    body,
  );
}
