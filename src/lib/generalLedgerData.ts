// Reads the data the General Ledger report needs. Kept apart from generalLedger.ts so the maths
// there stays free of the Supabase client and can be tested on its own.
import { supabase } from "@/integrations/supabase/client";
import { toCents, type GlAccount, type GlLine } from "./generalLedger";

/** Posted lines with their entry and account details, read in pages of 1000 (no aggregates). */
export async function loadGeneralLedgerData(): Promise<{ accounts: GlAccount[]; lines: GlLine[] }> {
  const { data: accRows, error: accError } = await supabase
    .from("accounts")
    .select("id,code,name,type")
    .order("code", { ascending: true });
  if (accError) throw accError;
  const accounts: GlAccount[] = ((accRows ?? []) as GlAccount[]).map((a) => ({
    id: a.id,
    code: a.code ?? "",
    name: a.name ?? "",
    type: a.type ?? "",
  }));

  const lines: GlLine[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("journal_lines")
      .select(
        "id,account_id,debit,credit,memo,journal_entries!inner(entry_date,created_at,reference,description,source_type,source_id,status)",
      )
      .eq("journal_entries.status", "posted")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of (data ?? []) as any[]) {
      const e = Array.isArray(r.journal_entries) ? r.journal_entries[0] : r.journal_entries;
      if (!e) continue;
      lines.push({
        id: r.id,
        account_id: r.account_id,
        debit: toCents(r.debit),
        credit: toCents(r.credit),
        memo: r.memo ?? null,
        entry_date: String(e.entry_date ?? "").slice(0, 10),
        entry_created_at: e.created_at ?? "",
        reference: e.reference ?? null,
        description: e.description ?? "",
        source_type: e.source_type ?? null,
        source_id: e.source_id ?? null,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return { accounts, lines };
}

