// Reads what the Project Profit report needs. Paged reads, no aggregates; every sum is done in
// projectProfit.ts. Read-only.
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, inChunks } from "./accounting";
import { COST_STATUSES, type PpBill, type PpInvoice, type PpProject } from "./projectProfit";

const cents = (n: unknown) => Math.round((Number(n) || 0) * 100);

export async function loadProjectProfitData(): Promise<{
  projects: PpProject[];
  invoices: PpInvoice[];
  bills: PpBill[];
}> {
  // Live invoices only: void and draft never count as sales.
  const invRows = await fetchAllRows<{
    id: string;
    invoice_number: string;
    issue_date: string;
    total: number | string;
    vat_amount: number | string | null;
    quotation_id: string | null;
  }>((from, to) =>
    supabase
      .from("invoices")
      .select("id,invoice_number,issue_date,total,vat_amount,quotation_id")
      .not("status", "in", "(void,draft)")
      .order("id")
      .range(from, to),
  );

  const quotationIds = [...new Set(invRows.map((i) => i.quotation_id).filter(Boolean))] as string[];
  const quotes = await inChunks<{ id: string; project_id: string | null }>(quotationIds, (ids) =>
    supabase.from("quotations").select("id,project_id").in("id", ids),
  );
  const projectOfQuotation = new Map(quotes.map((q) => [q.id, q.project_id]));

  const invoices: PpInvoice[] = invRows.map((i) => ({
    id: i.id,
    invoice_number: i.invoice_number,
    issue_date: String(i.issue_date ?? "").slice(0, 10),
    revenue: cents(i.total) - cents(i.vat_amount),
    project_id: (i.quotation_id && projectOfQuotation.get(i.quotation_id)) || null,
  }));

  const [{ data: accRows, error: accError }, billRows] = await Promise.all([
    supabase.from("accounts").select("id,code,name"),
    fetchAllRows<{
      id: string;
      bill_number: string | null;
      description: string | null;
      bill_date: string;
      amount: number | string;
      status: string;
      project_id: string | null;
      expense_account_id: string | null;
    }>((from, to) =>
      supabase
        .from("bills")
        .select("id,bill_number,description,bill_date,amount,status,project_id,expense_account_id")
        .in("status", COST_STATUSES)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (accError) throw new Error(accError.message);
  const accounts = new Map((accRows ?? []).map((a) => [a.id, a]));

  const bills: PpBill[] = billRows.map((b) => {
    const acc = b.expense_account_id ? accounts.get(b.expense_account_id) : undefined;
    return {
      id: b.id,
      bill_number: b.bill_number ?? null,
      description: b.description ?? "",
      bill_date: String(b.bill_date ?? "").slice(0, 10),
      amount: cents(b.amount),
      status: b.status,
      project_id: b.project_id ?? null,
      account_code: acc?.code ?? "",
      account_name: acc?.name ?? "",
    };
  });

  const projectIds = [
    ...new Set(
      [...invoices.map((i) => i.project_id), ...bills.map((b) => b.project_id)].filter(Boolean),
    ),
  ] as string[];
  const projRows = await inChunks<{
    id: string;
    job_number: string | null;
    title: string | null;
    location: string | null;
    client_id: string | null;
    client_display_name: string | null;
  }>(projectIds, (ids) =>
    supabase
      .from("projects")
      .select("id,job_number,title,location,client_id,client_display_name")
      .in("id", ids),
  );
  const clientIds = [
    ...new Set(projRows.filter((p) => !p.client_display_name).map((p) => p.client_id)),
  ].filter(Boolean) as string[];
  const profiles = await inChunks<{ id: string; full_name: string | null }>(clientIds, (ids) =>
    supabase.from("profiles").select("id,full_name").in("id", ids),
  );
  const names = new Map(profiles.map((p) => [p.id, p.full_name]));

  const projects: PpProject[] = projRows.map((p) => ({
    id: p.id,
    job_number: p.job_number ?? null,
    title: p.title ?? null,
    location: p.location ?? null,
    client_name: p.client_display_name || (p.client_id ? (names.get(p.client_id) ?? null) : null),
  }));

  return { projects, invoices, bills };
}
