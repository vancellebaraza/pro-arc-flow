import { supabase } from "@/integrations/supabase/client";
import { buildInvoiceHtml, type PrintableInvoice } from "@/lib/invoiceHtml";

export type { PrintableInvoice };

/** Opens a print-ready invoice in a new window; "Save as PDF" in the print dialog gives the PDF. */
export async function printInvoice(inv: PrintableInvoice): Promise<void> {
  // Open synchronously (inside the click) so popup blockers allow it, then fill once data arrives.
  const win = window.open("", "_blank");
  if (!win) throw new Error("Pop-up blocked. Allow pop-ups to print the invoice.");
  win.document.write("<p style='font-family:sans-serif'>Preparing invoice…</p>");

  const [linesRes, quoteRes] = await Promise.all([
    supabase
      .from("invoice_lines")
      .select("description,unit,qty,unit_cost,amount,sort_order")
      .eq("invoice_id", inv.id)
      .order("sort_order"),
    // Older invoices have no Labour line; the quotation's labour fills it in.
    inv.quotation_id
      ? supabase.from("quotations").select("labour").eq("id", inv.quotation_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const error = linesRes.error ?? quoteRes.error;
  if (error) {
    win.close();
    throw error;
  }

  win.document.open();
  win.document.write(
    buildInvoiceHtml(inv, linesRes.data ?? [], Number(quoteRes.data?.labour ?? 0)),
  );
  win.document.close();
}
