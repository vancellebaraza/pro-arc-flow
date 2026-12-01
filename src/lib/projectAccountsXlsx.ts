// Project Accounts Excel export (exceljs, loaded by dynamic import so it stays out of the main
// bundle). One formatted sheet per section: Summary, Quoted vs actual, Invoices, Client payments,
// Bills and Vendor payments. Real numbers (format #,##0.00) and real dates only; text is always
// written as text. Every figure is the one shown on screen.
import type * as ExcelJSNS from "exceljs";
import { formatDay } from "./generalLedger";
import {
  adjustmentTotals,
  kes,
  lineTotals,
  marginText,
  profitRule,
  revenueSplit,
  statusText,
} from "./projectPnl";
import { stageText, sumMoney, type ProjectAccounts } from "./projectAccounts";
import { loadLogo } from "./projectPnlPdf";

type ExcelJSModule = typeof ExcelJSNS;

export interface ProjectAccountsXlsxInput {
  data: ProjectAccounts;
  /** YYYY-MM-DD the file was generated (Nairobi). */
  generated: string;
}

const INK = "FF1A1A1A";
const RED = "FFC8202B";
const GREY = "FF6B6B6B";
const BAND = "FFF3F3F1";
const HAIRLINE = "FFE3E5E8";
const WHITE = "FFFFFFFF";
const FMT_AMOUNT = "#,##0.00";
const FMT_PROFIT = "#,##0.00;[Red]-#,##0.00";
const FMT_DATE = "dd mmm yyyy";

function ymdToDate(ymd: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? "");
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

type Cell = string | number | Date | null;
interface ColSpec {
  header: string;
  width: number;
  kind?: "text" | "amount" | "profit" | "date";
}

export async function buildProjectAccountsXlsx(input: ProjectAccountsXlsxInput): Promise<Blob> {
  const mod = await import("exceljs");
  const ExcelJS = ((mod as unknown as { default?: ExcelJSModule }).default ?? mod) as ExcelJSModule;
  const logo = await loadLogo();
  const wb = buildProjectAccountsWorkbook(ExcelJS, input, logo);
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function buildProjectAccountsWorkbook(
  ExcelJS: ExcelJSModule,
  input: ProjectAccountsXlsxInput,
  logo: { data: string; w: number; h: number } | null,
) {
  const { data } = input;
  const d = data.detail;
  const wb = new ExcelJS.Workbook();
  wb.creator = "FusionPro";
  wb.created = new Date();

  const font = (extra: Partial<ExcelJSNS.Font> = {}): Partial<ExcelJSNS.Font> => ({
    name: "Calibri",
    size: 10,
    color: { argb: INK },
    ...extra,
  });
  const hair = { style: "hair" as const, color: { argb: HAIRLINE } };
  const dark = { style: "thin" as const, color: { argb: INK } };

  // ---------------------------------------------------------------- Summary
  const ws = wb.addWorksheet("Summary", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 5 }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [{ width: 30 }, { width: 22 }, { width: 46 }];
  [20, 20, 20, 16].forEach((h, i) => (ws.getRow(i + 1).height = h));

  if (logo) {
    const id = wb.addImage({
      base64: logo.data,
      extension: logo.data.startsWith("data:image/png") ? "png" : "jpeg",
    });
    // Fitted inside a box, never stretched.
    const scale = Math.min(200 / logo.w, 60 / logo.h);
    ws.addImage(id, { tl: { col: 0.05, row: 0.1 }, ext: { width: logo.w * scale, height: logo.h * scale } });
  } else {
    ws.getCell("A1").value = {
      richText: [
        { text: "Fusion", font: font({ bold: true, size: 18 }) },
        { text: "Pro", font: font({ bold: true, size: 18, color: { argb: RED } }) },
      ],
    };
  }
  ws.getCell("B1").value = "Project Accounts";
  ws.getCell("B1").font = font({ bold: true, size: 18 });
  ws.getCell("B2").value = `${d.project.job_number ?? "No job number"}  ·  ${d.project.title ?? "Untitled project"}`;
  ws.getCell("B2").font = font({ bold: true, size: 12 });
  ws.getCell("B3").value = [
    d.project.location,
    `Stage: ${stageText(d.project.status)}${d.project.on_hold ? " (on hold)" : ""}`,
    data.clientName && `Client: ${data.clientName}`,
    data.billTo && `Bill to: ${data.billTo}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  ws.getCell("B3").font = font({ size: 9, color: { argb: GREY } });
  ws.getCell("B4").value = `Generated ${formatDay(input.generated)}  ·  All amounts in KES`;
  ws.getCell("B4").font = font({ size: 9, color: { argb: GREY } });

  const head = ws.getRow(5);
  head.values = ["Measure", "Amount (KES)", "Note"];
  head.height = 20;
  styleHeader(head, 3, (c) => (c === 2 ? "right" : "left"));

  const summary: [string, number | string, string, "amount" | "profit" | "text"][] = [
    ["Revenue", d.revenue, revenueSplit(d)?.join(", ") ?? "Invoices before VAT", "amount"],
    ["Costs", d.costs, d.pending_costs > 0 ? `Approved bills (+ ${kes(d.pending_costs)} pending)` : "Approved bills", "amount"],
    ["Profit", d.profit, "Revenue minus costs", "profit"],
    ["Margin", d.margin_pct === null ? "—" : marginText(d.margin_pct), "Profit as % of revenue", "text"],
    ["Received", d.received, "From the client", "amount"],
    ["Owed by client", d.receivable, "Invoiced total (with VAT) minus received", "amount"],
    ["Owed to vendors", d.payable, "Approved bills minus paid", "amount"],
    ["Cash position", d.cash_position, "Received minus paid to vendors", "profit"],
  ];
  summary.forEach(([label, value, note, kind], i) => {
    const r = ws.getRow(6 + i);
    r.getCell(1).value = label;
    r.getCell(2).value = value;
    r.getCell(3).value = note;
    r.getCell(1).font = font({ bold: label === "Profit" });
    r.getCell(2).font = font({ bold: true });
    r.getCell(3).font = font({ size: 9, color: { argb: GREY } });
    if (kind !== "text") r.getCell(2).numFmt = kind === "profit" ? FMT_PROFIT : FMT_AMOUNT;
    r.getCell(2).alignment = { horizontal: "right" };
    for (let c = 1; c <= 3; c++) r.getCell(c).border = { bottom: hair };
  });
  ws.getRow(6 + summary.length + 1).getCell(1).value = profitRule(d);
  ws.getRow(6 + summary.length + 1).getCell(1).font = font({ italic: true, size: 8.5, color: { argb: GREY } });

  // ---------------------------------------------------------------- Quoted vs actual
  const lt = lineTotals(data.lines);
  const showEng = data.lines.some((l) => l.engineer_actual !== null);
  const qCols: ColSpec[] = [
    { header: "Section", width: 44 },
    { header: "Quoted", width: 18, kind: "amount" },
    { header: "Actual (bills)", width: 18, kind: "amount" },
    { header: "Profit / loss", width: 18, kind: "profit" },
    ...(showEng ? [{ header: "Engineer's actual", width: 18, kind: "amount" as const }] : []),
  ];
  table(
    wb,
    "Quoted vs actual",
    qCols,
    data.lines.map((l) => [l.description, l.quoted, l.actual, l.profit, ...(showEng ? [l.engineer_actual] : [])]),
    ["Total", lt.quoted, lt.actual, lt.profit, ...(showEng ? [lt.engineer_actual] : [])],
  );

  // ---------------------------------------------------------------- Invoices
  const inv = d.invoices;
  const invSum = (f: (i: (typeof inv)[number]) => number) => sumMoney(inv.map(f));
  table(
    wb,
    "Invoices",
    [
      { header: "Invoice", width: 18 },
      { header: "Date", width: 14, kind: "date" },
      { header: "Status", width: 16 },
      { header: "Subtotal", width: 16, kind: "amount" },
      { header: "VAT", width: 14, kind: "amount" },
      { header: "Total", width: 16, kind: "amount" },
      { header: "Received", width: 16, kind: "amount" },
      { header: "Balance", width: 16, kind: "amount" },
    ],
    inv.map((i) => [
      i.invoice_number,
      ymdToDate(i.issue_date),
      statusText(i.status),
      i.subtotal,
      i.vat,
      i.total,
      i.received,
      sumMoney([i.total, -i.received]),
    ]),
    ["Subtotal", null, null, invSum((i) => i.subtotal), invSum((i) => i.vat), invSum((i) => i.total), invSum((i) => i.received), sumMoney([invSum((i) => i.total), -invSum((i) => i.received)])],
  );

  // ---------------------------------------------------------------- Client payments
  table(
    wb,
    "Client payments",
    [
      { header: "Date", width: 14, kind: "date" },
      { header: "Method", width: 16 },
      { header: "Reference", width: 26 },
      { header: "Invoice", width: 18 },
      { header: "Amount", width: 18, kind: "amount" },
    ],
    data.clientPayments.map((p) => [ymdToDate(p.date), p.method?.replace(/_/g, " ") ?? "", p.reference ?? "", p.invoice_number, p.amount]),
    ["Subtotal", null, null, null, sumMoney(data.clientPayments.map((p) => p.amount))],
  );

  // ---------------------------------------------------------------- Bills
  table(
    wb,
    "Bills",
    [
      { header: "Bill", width: 16 },
      { header: "Date", width: 14, kind: "date" },
      { header: "Vendor", width: 28 },
      { header: "Section", width: 30 },
      { header: "Account", width: 28 },
      { header: "Status", width: 14 },
      { header: "Amount", width: 16, kind: "amount" },
      { header: "Paid", width: 16, kind: "amount" },
    ],
    data.bills.map((b) => [b.bill_number ?? "", ymdToDate(b.bill_date), b.vendor, b.section, b.account, statusText(b.status), b.amount, b.paid]),
    ["Subtotal", null, null, null, null, null, sumMoney(data.bills.map((b) => b.amount)), sumMoney(data.bills.map((b) => b.paid))],
  );

  // ---------------------------------------------------------------- Vendor payments
  table(
    wb,
    "Vendor payments",
    [
      { header: "Date", width: 14, kind: "date" },
      { header: "Payee", width: 30 },
      { header: "Method", width: 16 },
      { header: "Account", width: 28 },
      { header: "Amount", width: 18, kind: "amount" },
    ],
    data.vendorPayments.map((p) => [ymdToDate(p.date), p.payee, p.method?.replace(/_/g, " ") ?? "", p.account, p.amount]),
    ["Subtotal", null, null, null, sumMoney(data.vendorPayments.map((p) => p.amount))],
  );

  // ---------------------------------------------------------------- Journal adjustments
  const adj = adjustmentTotals(d.adjustments);
  table(
    wb,
    "Journal adjustments",
    [
      { header: "Date", width: 14, kind: "date" },
      { header: "Reference", width: 22 },
      { header: "Description", width: 40 },
      { header: "Invoice", width: 18 },
      { header: "Account", width: 30 },
      { header: "Memo", width: 28 },
      { header: "Debit", width: 16, kind: "amount" },
      { header: "Credit", width: 16, kind: "amount" },
    ],
    // One row per journal line, with the entry repeated so the sheet can be filtered.
    d.adjustments.flatMap((a) =>
      a.lines.map((l): Cell[] => [
        ymdToDate(a.entry_date),
        a.reference ?? "",
        a.description,
        a.invoice_number ?? "",
        l.account,
        l.memo ?? "",
        l.debit || null,
        l.credit || null,
      ]),
    ),
    ["Total", null, null, null, null, null, adj.debit, adj.credit],
  );

  return wb;

  // ---- helpers (closed over the look above)
  function styleHeader(row: ExcelJSNS.Row, cols: number, align: (c: number) => "left" | "right") {
    for (let c = 1; c <= cols; c++) {
      const cell = row.getCell(c);
      cell.font = font({ bold: true, color: { argb: WHITE } });
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RED } };
      cell.alignment = { horizontal: align(c), vertical: "middle", wrapText: true };
    }
  }

  function table(
    book: ExcelJSNS.Workbook,
    name: string,
    cols: ColSpec[],
    rows: Cell[][],
    totals: Cell[],
  ) {
    const sheet = book.addWorksheet(name, {
      views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = cols.map((c) => ({ width: c.width }));
    const hr = sheet.getRow(1);
    hr.values = cols.map((c) => c.header);
    hr.height = 22;
    styleHeader(hr, cols.length, (c) => (cols[c - 1].kind === "amount" || cols[c - 1].kind === "profit" ? "right" : "left"));

    const numeric = (kind?: ColSpec["kind"]) => kind === "amount" || kind === "profit";
    const fmt = (kind?: ColSpec["kind"]) => (kind === "profit" ? FMT_PROFIT : kind === "date" ? FMT_DATE : kind === "amount" ? FMT_AMOUNT : undefined);

    rows.forEach((values, i) => {
      const row = sheet.getRow(2 + i);
      values.forEach((v, c) => {
        const cell = row.getCell(c + 1);
        cell.value = v;
        const f = fmt(cols[c].kind);
        if (f) cell.numFmt = f;
        cell.font = font();
        cell.border = { bottom: hair };
        cell.alignment = { vertical: "top", horizontal: numeric(cols[c].kind) ? "right" : "left", wrapText: !numeric(cols[c].kind) };
      });
    });
    if (rows.length === 0) {
      const none = sheet.getRow(2);
      none.getCell(1).value = "Nothing to list for this project.";
      none.getCell(1).font = font({ italic: true, color: { argb: GREY } });
    }

    // Totals row: live SUM formulas with the figure already worked out as the cached result.
    const first = 2;
    const last = 1 + Math.max(rows.length, 1);
    const tr = sheet.getRow(last + 1);
    totals.forEach((v, c) => {
      const cell = tr.getCell(c + 1);
      const col = cols[c];
      if (numeric(col.kind) && typeof v === "number" && rows.length > 0) {
        const letter = sheet.getColumn(c + 1).letter;
        cell.value = { formula: `SUM(${letter}${first}:${letter}${last})`, result: v };
      } else {
        cell.value = v;
      }
      const f = fmt(col.kind);
      if (f && numeric(col.kind)) cell.numFmt = f;
      cell.font = font({ bold: true });
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
      cell.border = { top: dark, bottom: dark };
      cell.alignment = { horizontal: numeric(col.kind) ? "right" : "left" };
    });
    for (let c = totals.length + 1; c <= cols.length; c++) {
      const cell = tr.getCell(c);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
      cell.border = { top: dark, bottom: dark };
    }
    if (rows.length > 0) sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: cols.length } };
  }
}
