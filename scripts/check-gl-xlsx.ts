// Builds the General Ledger workbook on sample data, reads the file back and checks it.
// Run: npx esbuild scripts/check-gl-xlsx.ts --bundle --platform=node --external:exceljs --external:jszip --outfile=node_modules/.check-gl-xlsx.cjs && node node_modules/.check-gl-xlsx.cjs
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { writeFileSync } from "node:fs";
import { buildLedger, type GlAccount, type GlLine } from "../src/lib/generalLedger";
import { buildGeneralLedgerWorkbook, DATA_HEADERS, FMT_BALANCE, ymdToDate } from "../src/lib/generalLedgerXlsx";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra = "") {
  if (cond) passed++;
  else {
    failed++;
    console.error(`FAIL: ${name} ${extra}`);
  }
}

// ---- sample ledger
const accounts: GlAccount[] = [
  { id: "a1", code: "1000", name: "Bank", type: "asset" },
  { id: "a2", code: "4000", name: "Sales", type: "revenue" },
  { id: "a3", code: "5100", name: "Materials & labour", type: "expense" },
];
let n = 0;
const line = (acc: string, date: string, debit: number, credit: number, desc: string, ref: string | null, src: string | null): GlLine => ({
  id: `l${String(++n).padStart(4, "0")}`,
  account_id: acc,
  debit,
  credit,
  memo: null,
  entry_date: date,
  entry_created_at: `${date}T08:00:00Z`,
  reference: ref,
  description: desc,
  source_type: src,
  source_id: null,
});
const lines: GlLine[] = [
  // before the period: opening balances
  line("a1", "2026-10-15", 500000, 0, "Opening deposit", "OPEN-1", "manual"),
  line("a2", "2026-10-15", 0, 500000, "Opening deposit", "OPEN-1", "manual"),
  // inside the period, including both edge dates
  line("a1", "2026-11-01", 1160000, 0, "Invoice INV-0001 payment", "PAY-1", "payment"),
  line("a2", "2026-11-01", 0, 1160000, "Invoice INV-0001", "INV-0001", "invoice"),
  line("a3", "2026-11-05", 250050, 0, "Bill BILL-7 cement and sand, delivered to the Syokimau site, second load of the week, with a very long description that must wrap", "BILL-7", "bill"),
  line("a1", "2026-11-05", 0, 250050, "Bill BILL-7 paid", "VP-1", "vendor_payment"),
  line("a3", "2026-11-09", 10000, 0, "=1+1 formula-looking description", "=HYPERLINK(\"x\")", "manual"),
  line("a1", "2026-11-09", 0, 10000, "+44 plus-led text", "-minus ref", "manual"),
  line("a1", "2026-11-09", 300, 0, "@mention text", "@ref", "manual"),
  line("a2", "2026-11-09", 0, 300, "Sales adjustment (reversal) ", null, null),
  // after the period: must not appear
  line("a1", "2026-11-10", 99900, 0, "Future", "F-1", "manual"),
  line("a2", "2026-11-10", 0, 99900, "Future", "F-2", "manual"),
];
const from = "2026-11-01";
const to = "2026-11-09";
const report = buildLedger(accounts, lines, { from, to, accountIds: [], text: "", source: "all", showInactive: false });
const entries = report.blocks.reduce((s, b) => s + b.rows.length, 0);

async function main() {
  const wb = buildGeneralLedgerWorkbook(ExcelJS as never, { report, from, to, filters: [], generated: "2026-11-09" });
  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  writeFileSync("node_modules/.sample-gl.xlsx", Buffer.from(buf));

  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf);
  check("two sheets, in order", back.worksheets.map((w) => w.name).join("|") === "General Ledger|Data");

  // ---------- sheet 1
  const ws = back.getWorksheet("General Ledger")!;
  check("gridlines hidden", ws.views[0]?.showGridLines === false);
  check("A4 landscape, fit to 1 page wide", ws.pageSetup.paperSize === 9 && ws.pageSetup.orientation === "landscape" && ws.pageSetup.fitToWidth === 1 && ws.pageSetup.fitToPage === true);
  check("column widths", [13, 26, 62, 17, 17, 17].every((w, i) => Math.abs((ws.getColumn(i + 1).width ?? 0) - w) < 0.5));
  const a1 = ws.getCell("A1").value as { richText?: { text: string; font?: { color?: { argb?: string } } }[] };
  check("wordmark is Fusion + red Pro", a1.richText?.[0]?.text === "Fusion" && a1.richText?.[1]?.text === "Pro" && a1.richText?.[1]?.font?.color?.argb === "FFC8202B");
  check("title and period lines", ws.getCell("A2").value === "General Ledger" && ws.getCell("A3").value === "1 Nov 2026 to 9 Nov 2026" && ws.getCell("A4").value === "All amounts in KES");
  check("filters line", String(ws.getCell("A5").value).startsWith("Filters: none"));

  // walk the blocks
  let state: "idle" | "entries" = "idle";
  let blocks = 0;
  let opening = 0, sumD = 0, sumE = 0, running = 0, listed = 0;
  let allNumeric = true, allDates = true, balanceFmtOk = true, runOk = true, closeOk = true;
  let grandD = 0, grandC = 0, sawGrand = false, sawCheck = "";
  let bandOk = true;
  const cents = (x: number) => Math.round(x * 100);
  ws.eachRow((row) => {
    const c1 = row.getCell(1).value;
    const c3 = row.getCell(3).value;
    if (state === "idle" && c3 === "Opening balance") {
      opening = cents(Number(row.getCell(6).value));
      running = opening; sumD = 0; sumE = 0;
      if (typeof row.getCell(6).value !== "number") allNumeric = false;
      state = "entries";
      return;
    }
    if (state === "entries") {
      if (c3 === "Closing balance") {
        const cD = cents(Number(row.getCell(4).value)), cE = cents(Number(row.getCell(5).value)), cF = cents(Number(row.getCell(6).value));
        if (!(opening + sumD - sumE === cF)) closeOk = false;
        if (!(cD === sumD && cE === sumE)) closeOk = false;
        if (row.getCell(6).numFmt !== FMT_BALANCE) balanceFmtOk = false;
        blocks++;
        state = "idle";
        return;
      }
      listed++;
      if (!(c1 instanceof Date)) allDates = false;
      for (const col of [4, 5, 6]) if (typeof row.getCell(col).value !== "number") allNumeric = false;
      const d = cents(Number(row.getCell(4).value)), c = cents(Number(row.getCell(5).value));
      sumD += d; sumE += c; running += d - c;
      if (running !== cents(Number(row.getCell(6).value))) runOk = false;
      if (row.getCell(6).numFmt !== FMT_BALANCE) balanceFmtOk = false;
      return;
    }
    if (c1 === "Grand total for the period") {
      sawGrand = true;
      grandD = cents(Number(row.getCell(4).value));
      grandC = cents(Number(row.getCell(5).value));
    }
    if (typeof c1 === "string" && c1.startsWith("Check:")) sawCheck = c1;
    if (typeof c1 === "string" && /^\d{4} {2}/.test(c1)) {
      const fill = row.getCell(1).fill as { fgColor?: { argb?: string } };
      if (fill?.fgColor?.argb !== "FFF3F3F1" || row.getCell(6).fill == null || !row.getCell(1).font?.bold) bandOk = false;
    }
  });
  check("one block per account", blocks === report.blocks.length && blocks === 3, `blocks=${blocks}`);
  check("each account band is grey (#F3F3F1), bold, filled across the row", bandOk);
  check("opening + debits - credits = closing, read from the cells (and the Closing row totals)", closeOk);
  check("running balance in every entry row follows the previous one", runOk);
  check("entries listed on sheet 1 = entries in the report", listed === entries, `${listed} vs ${entries}`);
  check("Debit, Credit and Balance cells are numbers", allNumeric);
  check("entry dates are real dates", allDates);
  check("Balance uses the Dr/Cr number format", balanceFmtOk);
  check("grand total equals report totals", sawGrand && grandD === report.totals.debit && grandC === report.totals.credit);
  check("balance check line says debits equal credits", sawCheck.startsWith("Check: debits equal credits"), sawCheck);
  check("future entries are not in the workbook", ![...JSON.stringify(ws.getSheetValues())].length || !JSON.stringify(ws.getSheetValues()).includes("Future"));
  // a real date cell, and the exact calendar day (no timezone shift)
  const firstDate = (() => {
    let v: unknown = null;
    ws.eachRow((r) => { if (v == null && r.getCell(1).value instanceof Date) v = r.getCell(1).value; });
    return v as Date;
  })();
  check("first entry date is 1 Nov 2026 (UTC midnight, no shift)", firstDate.toISOString() === "2026-11-01T00:00:00.000Z");
  check("date number format is dd mmm yyyy", (() => { let f = ""; ws.eachRow((r) => { if (!f && r.getCell(1).value instanceof Date) f = r.getCell(1).numFmt; }); return f === "dd mmm yyyy"; })());
  check("Source column is not on sheet 1", !JSON.stringify(ws.getSheetValues()).includes("SOURCE"));

  // ---------- sheet 2
  const ds = back.getWorksheet("Data")!;
  check("Data header row", DATA_HEADERS.every((h, i) => ds.getRow(1).getCell(i + 1).value === h));
  check("Data row count equals the number of entries", ds.rowCount - 1 === entries, `${ds.rowCount - 1} vs ${entries}`);
  check("Data frozen header row", ds.views[0]?.state === "frozen" && ds.views[0]?.ySplit === 1);
  let dataOk = true, dateOk = true, textOk = true;
  for (let r = 2; r <= ds.rowCount; r++) {
    const row = ds.getRow(r);
    const d = row.getCell(3).value;
    if (!(d instanceof Date)) dateOk = false;
    for (const c of [7, 8, 9]) if (typeof row.getCell(c).value !== "number") dataOk = false;
    if (row.getCell(3).numFmt !== "yyyy-mm-dd" || row.getCell(7).numFmt !== "#,##0.00") dataOk = false;
    for (const c of [1, 2, 4, 5, 6]) if (typeof row.getCell(c).value !== "string") textOk = false;
  }
  check("Data: Debit, Credit, Running balance are numbers with #,##0.00", dataOk);
  check("Data: dates are real dates", dateOk);
  check("Data: text columns are strings (never formulas)", textOk);
  // each account: running balance on Data ends at the closing balance
  for (const b of report.blocks) {
    let last: number | null = null;
    for (let r = 2; r <= ds.rowCount; r++) if (ds.getRow(r).getCell(1).value === b.account.code) last = cents(Number(ds.getRow(r).getCell(9).value));
    if (b.rows.length) check(`Data: last running balance of ${b.account.code} equals the closing balance`, last === b.closing, `${last} vs ${b.closing}`);
  }
  check("Data totals: sum of Debit/Credit = report totals", (() => {
    let d = 0, c = 0;
    for (let r = 2; r <= ds.rowCount; r++) { d += cents(Number(ds.getRow(r).getCell(7).value)); c += cents(Number(ds.getRow(r).getCell(8).value)); }
    return d === report.totals.debit && c === report.totals.credit;
  })());

  // ---------- the file itself: a real Excel Table, no formulas anywhere
  const zip = await JSZip.loadAsync(buf);
  const tableFiles = Object.keys(zip.files).filter((f) => f.startsWith("xl/tables/table"));
  check("the file contains exactly one Excel Table part", tableFiles.length === 1, tableFiles.join());
  const tableXml = await zip.file(tableFiles[0])!.async("string");
  check("table is named, has the 9 columns, a header row and an autofilter", tableXml.includes('name="GeneralLedgerData"') && (tableXml.match(/<tableColumn /g) ?? []).length === 9 && tableXml.includes("<autoFilter") && !tableXml.includes('headerRowCount="0"'));
  check("table range covers header + every entry", tableXml.includes(`ref="A1:I${entries + 1}"`), tableXml.slice(0, 200));
  const sheetXmls = await Promise.all(Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).map((f) => zip.file(f)!.async("string")));
  check("no cell in the file is a formula", sheetXmls.every((x) => !/<f[ >]/.test(x)));
  const shared = await zip.file("xl/sharedStrings.xml")!.async("string");
  check("text starting with = + - @ is stored as text", ["=1+1 formula-looking description", "+44 plus-led text", "-minus ref", "@mention text", "@ref"].every((t) => shared.includes(t)));
  check("ymdToDate is a UTC calendar date; junk gives null", ymdToDate("2026-02-28")!.toISOString() === "2026-02-28T00:00:00.000Z" && ymdToDate("") === null && ymdToDate(null) === null);

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
void main();
