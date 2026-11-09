// Reads the journal lines behind the Profit & Loss expense accounts, plus the bills, vendors and
// projects they point at. Read-only. Paged reads of 1000 (no aggregates) and batched lookups: one
// query per 100 ids, never one per row.
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows, inChunks } from "./accounting";
import { buildPlItems, type PlBill, type PlItem, type PlRawLine } from "./plDetail";

const cents = (n: unknown) => Math.round((Number(n) || 0) * 100);
const ACCOUNT_CHUNK = 100;

export async function loadPlItems(expenseAccountIds: string[]): Promise<PlItem[]> {
  const raw: PlRawLine[] = [];
  for (let i = 0; i < expenseAccountIds.length; i += ACCOUNT_CHUNK) {
    const ids = expenseAccountIds.slice(i, i + ACCOUNT_CHUNK);
    // Same population as the P&L totals (loadLedgerLines): every journal line, no status filter.
    const rows = await fetchAllRows<{
      id: string;
      account_id: string;
      debit: number | string | null;
      credit: number | string | null;
      memo: string | null;
      journal_entries:
        | {
            entry_date: string;
            description: string | null;
            reference: string | null;
            source_type: string | null;
            source_id: string | null;
          }
        | {
            entry_date: string;
            description: string | null;
            reference: string | null;
            source_type: string | null;
            source_id: string | null;
          }[]
        | null;
    }>((from, to) =>
      supabase
        .from("journal_lines")
        .select(
          "id,account_id,debit,credit,memo,journal_entries!inner(entry_date,description,reference,source_type,source_id)",
        )
        .in("account_id", ids)
        .order("id")
        .range(from, to),
    );
    for (const r of rows) {
      const e = Array.isArray(r.journal_entries) ? r.journal_entries[0] : r.journal_entries;
      if (!e) continue;
      raw.push({
        id: r.id,
        account_id: r.account_id,
        debit: cents(r.debit),
        credit: cents(r.credit),
        entry_date: String(e.entry_date ?? "").slice(0, 10),
        entry_description: e.description ?? null,
        entry_reference: e.reference ?? null,
        source_type: e.source_type ?? null,
        source_id: e.source_id ?? null,
        memo: r.memo ?? null,
      });
    }
  }

  const billIds = [
    ...new Set(raw.filter((l) => l.source_type === "bill" && l.source_id).map((l) => l.source_id!)),
  ];
  const billRows = await inChunks<PlBill>(billIds, (ids) =>
    supabase.from("bills").select("id,bill_number,description,vendor_id,project_id").in("id", ids),
  );
  const bills = new Map(billRows.map((b) => [b.id, b]));

  const vendorIds = [...new Set(billRows.map((b) => b.vendor_id).filter(Boolean))] as string[];
  const projectIds = [...new Set(billRows.map((b) => b.project_id).filter(Boolean))] as string[];
  const [vendors, projects] = await Promise.all([
    inChunks<{ id: string; name: string | null }>(vendorIds, (ids) =>
      supabase.from("vendors").select("id,name").in("id", ids),
    ),
    inChunks<{ id: string; job_number: string | null }>(projectIds, (ids) =>
      supabase.from("projects").select("id,job_number").in("id", ids),
    ),
  ]);

  return buildPlItems(raw, {
    bills,
    vendorNames: new Map(vendors.map((v) => [v.id, v.name ?? ""])),
    jobNumbers: new Map(projects.map((p) => [p.id, p.job_number ?? ""])),
  });
}
