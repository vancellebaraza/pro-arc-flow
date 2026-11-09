// Checks the printable invoice HTML: amounts and items are untouched, the signature block is there.
// Run: npx esbuild scripts/check-invoice-html.ts --bundle --platform=node --outfile=node_modules/.check-invoice-html.cjs && node node_modules/.check-invoice-html.cjs
import { buildInvoiceHtml, signatureBlockHtml, type PrintableInvoice } from "../src/lib/invoiceHtml";

let passed = 0;
let failed = 0;
const check = (name: string, cond: boolean) => {
  if (cond) passed++;
  else {
    failed++;
    console.error("FAIL:", name);
  }
};
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

const inv: PrintableInvoice = { id: "i", invoice_number: "INV-0005", issue_date: "2026-11-09", due_date: null, status: "draft", subtotal: 100000, vat_amount: 16000, total: 116000, client_name: "Acme <b>&</b>", job_number: null, project_title: null, site_location: null };
const lines = [
  { description: "Roof <script>alert(1)</script>", unit: "no.", qty: 2, unit_cost: 1500.5, amount: 3001 },
  { description: null, unit: null, qty: null, unit_cost: 10, amount: 10 },
];
const html = buildInvoiceHtml(inv, lines);

check("signature block appears exactly once", count(html, /class="sigs"/g) === 1 && signatureBlockHtml().includes("sigs"));
check("three columns: Signed by, Reviewed by, Approved by", ["Signed by", "Reviewed by", "Approved by"].every((t) => count(html, new RegExp(`>${t}<`, "g")) === 1) && count(html, /class="sig"/g) === 3);
check("each column has a signing line, a Name: and a Date: line", count(html, /class="sig-line"/g) === 3 && count(html, /<span>Name:<\/span>/g) === 3 && count(html, /<span>Date:<\/span>/g) === 3);
check("14 mm of space above the signing line", html.includes(".sig-space{height:14mm}"));
check("block and columns never split across pages", html.includes(".sigs{display:grid") && /\.sigs\{[^}]*break-inside:avoid;page-break-inside:avoid/.test(html) && /\.sig\{[^}]*break-inside:avoid/.test(html));
check("signature row is the last row, after the totals", html.indexOf(">Total<") < html.indexOf('class="sigs"'));
check("totals are unchanged", html.includes(">100000.00<") && html.includes(">16000.00<") && html.includes(">116000.00<"));
check("item amounts and unit costs unchanged", html.includes(">1500.50<") && html.includes(">3001.00<") && html.includes(">10.00<"));
check("item rows = number of lines", count(html, /<tr( class="lastitem")?><td>/g) === lines.length);
check("missing description/unit/qty print as blanks, not 'null' or 'undefined'", !/null|undefined/.test(html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<script>[\s\S]*?<\/script>/, "")));
check("text is escaped", !html.includes("<b>&</b>") && !html.includes("<script>alert(1)") && html.includes("&lt;script&gt;"));
check("no data goes into the signature fields (always blank)", !/<i>[^<]+<\/i>/.test(html));
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
