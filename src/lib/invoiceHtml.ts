// The printable invoice page as an HTML string. Kept free of the database client so it can be
// rendered and checked on its own. printInvoice (invoicePrint.ts) loads the lines and opens it.

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

export interface PrintableInvoice {
  id: string;
  invoice_number: string;
  issue_date: string;
  due_date: string | null;
  status: string;
  subtotal?: number;
  vat_amount?: number;
  total: number;
  client_name: string | null;
  job_number?: string | null;
  project_title?: string | null;
  site_location?: string | null;
}

export interface PrintableLine {
  description: string | null;
  unit: string | null;
  qty: number | string | null;
  unit_cost: number | string | null;
  amount: number | string | null;
}

/** Three signing columns. Blank by design: nothing is filled in from data. */
export function signatureBlockHtml(): string {
  const col = (title: string) =>
    `<div class="sig"><div class="sig-title">${title}</div><div class="sig-space"></div><div class="sig-line"></div>` +
    `<div class="sig-field"><span>Name:</span><i></i></div><div class="sig-field"><span>Date:</span><i></i></div></div>`;
  return `<div class="sigs">${col("Signed by")}${col("Reviewed by")}${col("Approved by")}</div>`;
}

export function buildInvoiceHtml(inv: PrintableInvoice, lines: PrintableLine[]): string {
  const rows = lines
    .map(
      (l, i) =>
        `<tr${i === lines.length - 1 ? ' class="lastitem"' : ""}><td>${esc(l.description)}</td><td>${esc(l.unit)}</td><td class="r">${esc(l.qty)}</td><td class="r">${Number(l.unit_cost).toFixed(2)}</td><td class="r">${Number(l.amount).toFixed(2)}</td></tr>`,
    )
    .join("");
  const totalRow = (label: string, v: number) =>
    `<tr class="tot"><td colspan="4" class="r">${label}</td><td class="r">${v.toFixed(2)}</td></tr>`;

  const detail = [
    inv.job_number ? `Job no.: ${esc(inv.job_number)}` : "",
    inv.project_title ? `Project: ${esc(inv.project_title)}` : "",
    inv.site_location ? `Site: ${esc(inv.site_location)}` : "",
  ].filter(Boolean);

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.invoice_number)}</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;color:#111}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:20px}
th,td{border-bottom:1px solid #ddd;padding:8px;text-align:left;font-size:14px}.r{text-align:right}.tot td{font-weight:600;border-bottom:none}
.muted{color:#666;font-size:14px}
thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
tr.lastitem,tr.tot{break-after:avoid;page-break-after:avoid}
tr.signrow td{border-bottom:none;padding:36px 0 0}
.sigs{display:grid;grid-template-columns:repeat(3,1fr);gap:28px;break-inside:avoid;page-break-inside:avoid}
.sig{min-width:0;break-inside:avoid;page-break-inside:avoid}
.sig-title{font-size:14px;font-weight:600}
.sig-space{height:14mm}
.sig-line{border-top:1px solid #111}
.sig-field{display:flex;align-items:flex-end;gap:6px;margin-top:12px;font-size:12px;color:#444}
.sig-field i{flex:1;min-width:0;border-bottom:1px solid #999;height:12px}
@media (max-width:520px){.sigs{grid-template-columns:1fr}}
@media print{.sigs{grid-template-columns:repeat(3,1fr)}}
</style></head><body>
<h1>Invoice ${esc(inv.invoice_number)}</h1>
<div class="muted">${inv.client_name ? `Bill to: ${esc(inv.client_name)}<br>` : ""}${detail.map((d) => `${d}<br>`).join("")}Issued ${esc(new Date(inv.issue_date).toLocaleDateString())}${inv.due_date ? ` • Due ${esc(new Date(inv.due_date).toLocaleDateString())}` : ""} • Status: ${esc(inv.status)}</div>
<table><thead><tr><th>Description</th><th>Unit</th><th class="r">Qty</th><th class="r">Unit cost</th><th class="r">Amount</th></tr></thead><tbody>${rows}
${inv.subtotal != null ? totalRow("Subtotal", Number(inv.subtotal)) : ""}${inv.vat_amount != null ? totalRow("VAT", Number(inv.vat_amount)) : ""}${totalRow("Total", Number(inv.total))}
<tr class="signrow"><td colspan="5">${signatureBlockHtml()}</td></tr>
</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`;
}
