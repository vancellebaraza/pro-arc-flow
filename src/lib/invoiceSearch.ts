export interface SearchableInvoice {
  invoice_number: string;
  total: number | string | null;
  job_number?: string | null;
  project_title?: string | null;
  site_location?: string | null;
  client_name?: string | null;
}

const money = (v: unknown) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

/**
 * Case-insensitive match on invoice number, client, job number, project title and site location.
 * Every word typed must match something, so "water syokimau" narrows the list.
 * A word that is a number (also "133,284.00") additionally matches the invoice amount exactly.
 */
export function matchesInvoiceSearch(inv: SearchableInvoice, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const text = [inv.invoice_number, inv.client_name, inv.job_number, inv.project_title, inv.site_location]
    .map((v) => (v ?? "").toLowerCase())
    .join("\n");
  const total = inv.total == null ? NaN : money(inv.total);

  return words.every((word) => {
    if (text.includes(word)) return true;
    const numeric = word.replace(/,/g, "");
    return /^\d+(\.\d+)?$/.test(numeric) && !Number.isNaN(total) && money(numeric) === total;
  });
}
