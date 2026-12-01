// Saves a quotation's lines in place. Bills point at lines through bills.quotation_item_id, so a
// line must keep its id for as long as it exists: existing lines are updated, new ones inserted and
// only the removed ones deleted.
import { supabase } from "@/integrations/supabase/client";

export interface QuotationLineDraft {
  id?: string;
  type: "item" | "subtitle";
  description: string;
  unit: string;
  qty: number;
  unit_cost: number;
  amount: number;
}

/**
 * Gives every new line its id before saving. Keep the returned lines in state: a second save, or a
 * retry after a failure, then updates the same rows instead of inserting them again.
 */
export function withLineIds<T extends QuotationLineDraft>(items: T[]): (T & { id: string })[] {
  return items.map((it) => ({ ...it, id: it.id ?? crypto.randomUUID() }));
}

export async function saveQuotationItems(
  quotationId: string,
  items: (QuotationLineDraft & { id: string })[],
): Promise<void> {
  const table = () => supabase.from("quotation_items") as any;
  const { data, error } = await table().select("id").eq("quotation_id", quotationId);
  if (error) throw error;
  const keep = new Set(items.map((it) => it.id));
  const removed = ((data ?? []) as { id: string }[]).map((r) => r.id).filter((id) => !keep.has(id));

  // Deleting comes first: if the database refuses, no line has been changed yet.
  if (removed.length > 0) {
    const { error: deleteError } = await table()
      .delete()
      .eq("quotation_id", quotationId)
      .in("id", removed);
    if (deleteError) {
      if (deleteError.code === "23503") {
        throw new Error(
          "A line you removed has bills recorded against it, so it cannot be deleted. Reload the page to restore it.",
        );
      }
      throw deleteError;
    }
  }

  if (items.length === 0) return;
  // actual_cost is left out on purpose: this page does not edit it, so the stored value stays.
  const rows = items.map((it, idx) => ({
    id: it.id,
    quotation_id: quotationId,
    type: it.type,
    description: it.description,
    unit: it.unit || null,
    qty: it.qty,
    unit_cost: it.unit_cost,
    amount: it.amount,
    sort_order: idx,
  }));
  const { error: saveError } = await table().upsert(rows, { onConflict: "id" });
  if (saveError) throw saveError;
}
