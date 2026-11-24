// Project Accounts: one card per project (figures from project_pnl_summary) and a full detail view
// (project_pnl, project_pnl_lines plus the payments behind the invoices and bills). Every headline
// figure comes from the database; the browser only groups rows, adds up the subtotal rows (in cents)
// and picks the card colour.
import { supabase } from "@/integrations/supabase/client";
import { inChunks } from "@/lib/accounting";
import { errorMessage } from "@/lib/errorMessage";
import { STATUS_LABEL } from "@/lib/services";
import { matchesProjectSearch } from "@/lib/projectSearch";
import {
  loadPnlDetail,
  loadPnlLines,
  loadPnlSummary,
  type PnlDetail,
  type PnlLine,
} from "@/lib/projectPnl";

// ---------------------------------------------------------------- cards

export type FinState = "green" | "amber" | "red" | "grey" | "blue";

export const STATE_META: Record<FinState, { label: string; hint: string; bar: string; dot: string }> = {
  green: { label: "Profit, fully paid", hint: "Profit and the client has paid in full", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  amber: { label: "Client owes", hint: "Money still owed by the client", bar: "bg-amber-500", dot: "bg-amber-500" },
  red: { label: "Loss", hint: "Costs are higher than revenue", bar: "bg-red-500", dot: "bg-red-500" },
  grey: { label: "Not invoiced", hint: "No invoice has been issued yet", bar: "bg-zinc-400", dot: "bg-zinc-400" },
  blue: { label: "In progress, no costs", hint: "Work in progress, no costs recorded yet", bar: "bg-sky-500", dot: "bg-sky-500" },
};

export interface AccountCard {
  project_id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
  status: string | null;
  on_hold: boolean;
  client_name: string | null;
  /** Names the project was invoiced to, for searching. */
  bill_to: string | null;
  revenue: number;
  costs: number;
  profit: number;
  invoiced: boolean;
  /** Invoiced total (with VAT) minus received. */
  owed: number;
  state: FinState;
}

const c = (n: number) => Math.round(n * 100);
const k = (cents: number) => cents / 100;

/** The card colour. Order matters: a loss is red even when paid, and unpaid profit is amber. */
export function classify(a: { invoiced: boolean; status: string | null; costs: number; profit: number; owed: number }): FinState {
  if (!a.invoiced) {
    const working = a.status === "in_progress" || a.status === "scheduled";
    return working && a.costs <= 0 ? "blue" : "grey";
  }
  if (a.profit < 0) return "red";
  if (a.owed > 0.005) return "amber";
  return "green";
}

interface ProjectRow {
  id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
  status: string | null;
  on_hold: boolean | null;
  archived: boolean | null;
  client_id: string | null;
  client_display_name: string | null;
}

/** Reads every row of a query, a page at a time (the API returns at most 1000 rows per call). */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function loadAccountCards(): Promise<AccountCard[]> {
  try {
    const summary = await loadPnlSummary("", "");
    const approved = await readAll<{ project_id: string }>((a, b) =>
      supabase.from("quotations").select("project_id").eq("status", "approved").order("id").range(a, b),
    );
    const ids = [...new Set([...summary.map((r) => r.project_id), ...approved.map((r) => r.project_id)])];
    const [projects, voidBills] = await Promise.all([
      inChunks<ProjectRow>(ids, (chunk) =>
        supabase
          .from("projects")
          .select("id,job_number,title,location,status,on_hold,archived,client_id,client_display_name")
          .in("id", chunk),
      ),
      inChunks<{ project_id: string | null; amount: number | string }>(ids, (chunk) =>
        supabase.from("bills").select("project_id,amount").eq("status", "void").in("project_id", chunk),
      ),
    ]);
    const byId = new Map(projects.map((p) => [p.id, p]));
    const inSummary = new Map(summary.map((r) => [r.project_id, r]));
    const voidCostCents = new Map<string, number>();
    for (const bill of voidBills) {
      if (!bill.project_id) continue;
      voidCostCents.set(bill.project_id, (voidCostCents.get(bill.project_id) ?? 0) + c(Number(bill.amount) || 0));
    }

    const clientIds = [...new Set(projects.map((p) => p.client_id).filter((v): v is string => !!v))];
    const profiles = await inChunks<{ id: string; full_name: string | null }>(clientIds, (chunk) =>
      supabase.from("profiles").select("id,full_name").in("id", chunk),
    );
    const profileName = new Map(profiles.map((p) => [p.id, p.full_name]));

    // Invoiced totals per project (with VAT), to tell "fully paid" from "client still owes".
    const invoices = await readAll<{
      total: number | string;
      client_display_name: string | null;
      quotations: { project_id: string } | null;
    }>((a, b) =>
      supabase
        .from("invoices")
        .select("total,client_display_name,quotations!inner(project_id)")
        .not("status", "in", "(void,draft)")
        .order("id")
        .range(a, b) as never,
    );
    const invoicedCents = new Map<string, number>();
    const billTo = new Map<string, Set<string>>();
    for (const i of invoices) {
      const pid = i.quotations?.project_id;
      if (!pid) continue;
      invoicedCents.set(pid, (invoicedCents.get(pid) ?? 0) + c(Number(i.total) || 0));
      if (i.client_display_name) {
        const set = billTo.get(pid) ?? new Set<string>();
        set.add(i.client_display_name);
        billTo.set(pid, set);
      }
    }

    const cards: AccountCard[] = [];
    for (const id of ids) {
      const p = byId.get(id);
      if (!p) continue;
      const s = inSummary.get(id);
      if (p.archived && !s) continue; // archived projects only show when money has moved
      const revenue = s?.revenue ?? 0;
      const costs = k(c(s?.costs ?? 0) - (voidCostCents.get(id) ?? 0));
      const profit = k(c(s?.profit ?? 0) + (voidCostCents.get(id) ?? 0));
      const invoiced = invoicedCents.has(id);
      const owed = k((invoicedCents.get(id) ?? 0) - c(s?.received ?? 0));
      cards.push({
        project_id: id,
        job_number: p.job_number,
        title: p.title,
        location: p.location,
        status: p.status,
        on_hold: !!p.on_hold,
        client_name: p.client_display_name ?? (p.client_id ? (profileName.get(p.client_id) ?? null) : null),
        bill_to: [...(billTo.get(id) ?? [])].join(", ") || null,
        revenue,
        costs,
        profit,
        invoiced,
        owed,
        state: classify({ invoiced, status: p.status, costs, profit, owed }),
      });
    }
    return cards.sort((x, y) => (y.job_number ?? "").localeCompare(x.job_number ?? ""));
  } catch (e) {
    throw new Error(errorMessage(e, "Could not load the projects."));
  }
}

export type CardFilter = "all" | `state:${FinState}` | `stage:${string}`;

export function filterCards(cards: AccountCard[], text: string, filter: CardFilter): AccountCard[] {
  return cards.filter((card) => {
    if (filter.startsWith("state:") && card.state !== filter.slice(6)) return false;
    if (filter.startsWith("stage:") && card.status !== filter.slice(6)) return false;
    return matchesProjectSearch(
      {
        job_number: card.job_number,
        title: card.title,
        client_name: [card.client_name, card.bill_to].filter(Boolean).join(" "),
        location: card.location,
      },
      text,
    );
  });
}

export const stageText = (status: string | null) => (status ? (STATUS_LABEL[status] ?? status.replace(/_/g, " ")) : "—");

// ---------------------------------------------------------------- detail

export interface ClientPaymentRow {
  date: string;
  method: string | null;
  reference: string | null;
  invoice_number: string;
  amount: number;
}

export interface BillRow {
  id: string;
  bill_number: string | null;
  bill_date: string;
  vendor: string;
  description: string | null;
  payee_name: string | null;
  vendor_is_petty: boolean;
  section: string;
  account: string;
  status: string;
  amount: number;
  paid: number;
  quotation_item_id: string | null;
  is_quoted_labour: boolean;
}

export interface QuotationItemRow {
  id: string;
  quotation_id: string;
  type: string | null;
  description: string;
  unit: string | null;
  qty: number;
  unit_cost: number;
  amount: number;
  sort_order: number;
}

export interface VendorPaymentRow {
  date: string;
  payee: string;
  method: string | null;
  account: string;
  amount: number;
}

export interface ProjectAccounts {
  detail: PnlDetail;
  lines: PnlLine[];
  clientName: string | null;
  billTo: string | null;
  clientPayments: ClientPaymentRow[];
  bills: BillRow[];
  quotationItems: QuotationItemRow[];
  vendorPayments: VendorPaymentRow[];
}

/** Adds money values in cents so subtotal rows never drift. */
export const sumMoney = (values: number[]) => k(values.reduce((s, v) => s + c(v), 0));

export async function loadProjectAccounts(projectId: string): Promise<ProjectAccounts> {
  const [detail, lines] = await Promise.all([loadPnlDetail(projectId), loadPnlLines(projectId)]);
  try {
    const invoiceIds = detail.invoices.map((i) => i.id).filter(Boolean);
    const billIds = detail.bills.map((b) => b.id);

    const [projRes, invMeta, allocs, billMeta, vpAllocs] = await Promise.all([
      supabase.from("projects").select("client_id,client_display_name").eq("id", projectId).maybeSingle(),
      inChunks<{ client_display_name: string | null }>(invoiceIds, (chunk) =>
        supabase.from("invoices").select("client_display_name").in("id", chunk),
      ),
      inChunks<{
        invoice_id: string;
        amount_applied: number | string;
        payments: { received_date: string; method: string | null; reference: string | null } | null;
      }>(invoiceIds, (chunk) =>
        supabase
          .from("payment_allocations")
          .select("invoice_id,amount_applied,payments!inner(received_date,method,reference,voided_at)")
          .is("payments.voided_at", null)
          .in("invoice_id", chunk) as never,
      ),
      inChunks<{
        id: string;
        is_quoted_labour: boolean | null;
        quotation_items: { description: string | null } | null;
      } & { quotation_item_id: string | null }>(billIds, (chunk) =>
        supabase.from("bills").select("id,is_quoted_labour,quotation_item_id,quotation_items(description)").in("id", chunk) as never,
      ),
      inChunks<{
        bill_id: string;
        amount_applied: number | string;
        vendor_payments: {
          id: string;
          paid_date: string;
          payee_name: string | null;
          method: string | null;
          payment_account_id: string | null;
        } | null;
      }>(billIds, (chunk) =>
        supabase
          .from("vendor_payment_allocations")
          .select("bill_id,amount_applied,vendor_payments(id,paid_date,payee_name,method,payment_account_id)")
          .in("bill_id", chunk) as never,
      ),
    ]);
    if (projRes.error) throw new Error(projRes.error.message);

    let clientName = projRes.data?.client_display_name ?? null;
    if (!clientName && projRes.data?.client_id) {
      const { data } = await supabase.from("profiles").select("full_name").eq("id", projRes.data.client_id).maybeSingle();
      clientName = data?.full_name ?? null;
    }
    const billTo = [...new Set(invMeta.map((i) => i.client_display_name).filter((v): v is string => !!v))].join(", ") || null;

    const sectionIds = [...new Set(lines.map((line) => line.line_key).filter((key) => key !== "labour" && key !== "other"))];
    const sectionItems = await inChunks<{ id: string; quotation_id: string }>(sectionIds, (chunk) =>
      supabase.from("quotation_items").select("id,quotation_id").in("id", chunk),
    );
    const quotationIds = [...new Set(sectionItems.map((item) => item.quotation_id))];
    const quotationItems = await inChunks<QuotationItemRow>(quotationIds, (chunk) =>
      supabase
        .from("quotation_items")
        .select("id,quotation_id,type,description,unit,qty,unit_cost,amount,sort_order")
        .in("quotation_id", chunk)
        .order("sort_order"),
    );

    const invNo = new Map(detail.invoices.map((i) => [i.id, i.invoice_number]));
    const clientPayments: ClientPaymentRow[] = allocs
      .map((a) => ({
        date: a.payments?.received_date ?? "",
        method: a.payments?.method ?? null,
        reference: a.payments?.reference ?? null,
        invoice_number: invNo.get(a.invoice_id) ?? "—",
        amount: Number(a.amount_applied) || 0,
      }))
      .sort((x, y) => x.date.localeCompare(y.date) || x.invoice_number.localeCompare(y.invoice_number));

    const meta = new Map(billMeta.map((m) => [m.id, m]));
    const bills: BillRow[] = detail.bills.map((b) => {
      const m = meta.get(b.id);
      return {
        id: b.id,
        bill_number: b.bill_number,
        bill_date: b.bill_date,
        vendor: b.vendor ?? "—",
        description: b.description,
        payee_name: b.payee_name,
        vendor_is_petty: b.vendor_is_petty,
        section: m?.is_quoted_labour ? "Labour" : (m?.quotation_items?.description ?? "—"),
        account: b.expense_account ?? "—",
        status: b.status,
        amount: b.amount,
        paid: b.paid,
        quotation_item_id: m?.quotation_item_id ?? null,
        is_quoted_labour: !!m?.is_quoted_labour,
      };
    });

    // One row per vendor payment; the amount is the part that went to this project's bills.
    const billVendor = new Map(detail.bills.map((b) => [b.id, b.vendor ?? "—"]));
    const accountIds = [...new Set(vpAllocs.map((v) => v.vendor_payments?.payment_account_id).filter((v): v is string => !!v))];
    const accounts = await inChunks<{ id: string; code: string; name: string }>(accountIds, (chunk) =>
      supabase.from("accounts").select("id,code,name").in("id", chunk),
    );
    const accountName = new Map(accounts.map((a) => [a.id, `${a.code} ${a.name}`]));
    const grouped = new Map<string, { row: VendorPaymentRow; cents: number }>();
    for (const v of vpAllocs) {
      const p = v.vendor_payments;
      if (!p) continue;
      const g = grouped.get(p.id) ?? {
        cents: 0,
        row: {
          date: p.paid_date,
          payee: p.payee_name?.trim() || billVendor.get(v.bill_id) || "—",
          method: p.method,
          account: p.payment_account_id ? (accountName.get(p.payment_account_id) ?? "—") : "—",
          amount: 0,
        },
      };
      g.cents += c(Number(v.amount_applied) || 0);
      grouped.set(p.id, g);
    }
    const vendorPayments = [...grouped.values()]
      .map((g) => ({ ...g.row, amount: k(g.cents) }))
      .sort((x, y) => x.date.localeCompare(y.date));

    return {
      detail,
      lines,
      clientName,
      billTo,
      clientPayments,
      bills,
      quotationItems: quotationItems.sort((a, b) => a.sort_order - b.sort_order),
      vendorPayments,
    };
  } catch (e) {
    throw new Error(errorMessage(e, "Could not load this project's accounts."));
  }
}
