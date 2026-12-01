// The projects and invoices a manual journal entry can be tied to, with the customer behind each.
import { supabase } from "@/integrations/supabase/client";
import { inChunks } from "@/lib/accounting";

export interface LinkProject {
  id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
  client: string | null;
}

export interface LinkInvoice {
  id: string;
  invoice_number: string;
  status: string;
  project_id: string | null;
  customer: string | null;
}

export interface LinkOptions {
  projects: LinkProject[];
  /** Every invoice, void ones included, so existing entries can still be labelled. */
  invoices: LinkInvoice[];
}

/** Reads every row of a query, a page at a time (the API returns at most 1000 rows per call). */
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function loadLinkOptions(): Promise<LinkOptions> {
  const [projects, invoices] = await Promise.all([
    readAll<{
      id: string;
      job_number: string | null;
      title: string | null;
      location: string | null;
      client_id: string | null;
      client_display_name: string | null;
    }>((a, b) =>
      supabase
        .from("projects")
        .select("id,job_number,title,location,client_id,client_display_name")
        .order("job_number", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    readAll<{
      id: string;
      invoice_number: string;
      status: string;
      client_id: string | null;
      client_display_name: string | null;
      quotations: { project_id: string | null } | null;
    }>((a, b) =>
      supabase
        .from("invoices")
        .select("id,invoice_number,status,client_id,client_display_name,quotations(project_id)")
        .order("invoice_number", { ascending: false })
        .order("id")
        .range(a, b) as never,
    ),
  ]);

  const clientIds = [
    ...new Set(
      [...projects, ...invoices]
        .filter((r) => !r.client_display_name)
        .map((r) => r.client_id)
        .filter((v): v is string => !!v),
    ),
  ];
  const profiles = await inChunks<{ id: string; full_name: string | null }>(clientIds, (ids) =>
    supabase.from("profiles").select("id,full_name").in("id", ids),
  );
  const names = new Map(profiles.map((p) => [p.id, p.full_name]));
  const nameOf = (r: { client_id: string | null; client_display_name: string | null }) =>
    r.client_display_name || (r.client_id ? (names.get(r.client_id) ?? null) : null);

  return {
    projects: projects.map((p) => ({
      id: p.id,
      job_number: p.job_number,
      title: p.title,
      location: p.location,
      client: nameOf(p),
    })),
    invoices: invoices.map((i) => ({
      id: i.id,
      invoice_number: i.invoice_number,
      status: i.status,
      project_id: i.quotations?.project_id ?? null,
      customer: nameOf(i),
    })),
  };
}

/** "FP-2026-0052 · Roof repairs" */
export const projectLabel = (p: Pick<LinkProject, "job_number" | "title">) =>
  [p.job_number, p.title].filter(Boolean).join(" · ") || "Untitled project";
