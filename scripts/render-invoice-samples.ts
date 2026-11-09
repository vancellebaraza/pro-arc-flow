// Writes sample printable invoices (HTML) so they can be printed to PDF and inspected.
// Run: npx esbuild scripts/render-invoice-samples.ts --bundle --platform=node --outfile=node_modules/.render-invoice.cjs && node node_modules/.render-invoice.cjs <outDir>
import { mkdirSync, writeFileSync } from "node:fs";
import { buildInvoiceHtml, type PrintableInvoice, type PrintableLine } from "../src/lib/invoiceHtml";

const out = process.argv[2] ?? ".";
mkdirSync(out, { recursive: true });

const line = (i: number, long = false): PrintableLine => ({
  description: long
    ? `Item ${i}: supply, delivery and installation of galvanised steel roofing sheets, gauge 28, including ridge caps, flashing, fixing screws and sealant, at the second-floor extension on the northern wing`
    : `Item ${i}`,
  unit: i % 3 === 0 ? null : "no.",
  qty: i % 4 === 0 ? null : i,
  unit_cost: 1500.5 * i,
  amount: 1500.5 * i * i,
});
const mk = (n: number, long = false) => Array.from({ length: n }, (_, i) => line(i + 1, long));
const base: PrintableInvoice = {
  id: "x",
  invoice_number: "INV-0005",
  issue_date: "2026-11-09",
  due_date: "2026-11-30",
  status: "draft",
  subtotal: 100000,
  vat_amount: 16000,
  total: 116000,
  client_name: "Acme Construction & Sons Ltd",
  job_number: "JOB-0117",
  project_title: "Roof repair",
  site_location: "Syokimau, Mombasa Road",
};

const cases: Record<string, [PrintableInvoice, PrintableLine[]]> = {
  short: [base, mk(3)],
  medium: [base, mk(12, true)],
  // a long list; the sweep below finds counts where the totals land near the page end
  long: [base, mk(60)],
  missing: [{ ...base, client_name: null, job_number: null, project_title: null, site_location: null, due_date: null, subtotal: undefined, vat_amount: undefined }, mk(2)],
  longnames: [{ ...base, client_name: "A very long client name ".repeat(8), project_title: "Project ".repeat(30) }, mk(5, true)],
};
for (let n = 14; n <= 26; n += 1) cases[`sweep${n}`] = [base, mk(n, true)];

for (const [name, [inv, lines]] of Object.entries(cases)) {
  writeFileSync(`${out}/${name}.html`, buildInvoiceHtml(inv, lines));
}
console.log(`wrote ${Object.keys(cases).length} files to ${out}`);
