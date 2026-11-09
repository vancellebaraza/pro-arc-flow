// Client-side General Ledger Excel export (exceljs, loaded by dynamic import so it stays out of the
// main bundle). Sheet 1 looks like the General Ledger PDF; sheet 2 is a flat Excel Table for
// sorting, filtering, pivots and Power Query. Both are built once from the same GlReport the screen,
// the PDF and the CSV use, so opening/closing balances follow the same rules. Real numbers and real
// dates only; text is always written as text (a string cell never runs as a formula).
import type * as ExcelJSNS from "exceljs";
import { periodLabel, formatDay, type GlReport } from "./generalLedger";

type ExcelJSModule = typeof ExcelJSNS;

export interface GeneralLedgerXlsxInput {
  report: GlReport;
  from: string;
  to: string;
  /** Human readable filter notes, e.g. "Source: Invoices". */
  filters: string[];
  /** YYYY-MM-DD the report was generated (Nairobi). */
  generated: string;
}

// ---- look (mirrors generalLedgerPdf.ts)
const INK = "FF1A1A1A";
const RED = "FFC8202B";
const GREY = "FF6B6B6B";
const GREEN = "FF15803D";
const BAND = "FFF3F3F1";
const HAIRLINE = "FFE3E5E8";

export const FMT_DATE = "dd mmm yyyy";
export const FMT_AMOUNT_BLANK_ZERO = "#,##0.00;-#,##0.00;";
export const FMT_BALANCE = '#,##0.00 "Dr";#,##0.00 "Cr";0.00';

/** YYYY-MM-DD to a real Excel date. UTC midnight, so the calendar day can never shift. */
export function ymdToDate(ymd: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? "");
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

const units = (cents: number) => cents / 100;

/** Builds the workbook with an already loaded exceljs module (the browser loads it on demand). */
export function buildGeneralLedgerWorkbook(ExcelJS: ExcelJSModule, input: GeneralLedgerXlsxInput) {
  const { report } = input;
  const wb = new ExcelJS.Workbook();
  wb.creator = "FusionPro";
  wb.created = new Date();
  buildFormattedSheet(wb, input);
  buildDataSheet(wb, report);
  return wb;
}

/** Loads exceljs on demand and returns the .xlsx file bytes. */
export async function buildGeneralLedgerXlsx(input: GeneralLedgerXlsxInput): Promise<Blob> {
  const mod = await import("exceljs");
  const ExcelJS = ((mod as unknown as { default?: ExcelJSModule }).default ?? mod) as ExcelJSModule;
  const wb = buildGeneralLedgerWorkbook(ExcelJS, input);
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

// ---------------------------------------------------------------- sheet 1: the PDF-style view

function buildFormattedSheet(wb: ExcelJSNS.Workbook, input: GeneralLedgerXlsxInput) {
  const { report } = input;
  const ws = wb.addWorksheet("General Ledger", {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    },
  });
  ws.headerFooter.oddFooter = `&L&8FusionPro Accounting  ·  General Ledger  ·  ${periodLabel(input.from, input.to).replace(/&/g, "&&")}&R&8Page &P of &N`;

  ws.columns = [
    { width: 13 }, // Date
    { width: 26 }, // Reference
    { width: 62 }, // Description
    { width: 17 }, // Debit
    { width: 17 }, // Credit
    { width: 17 }, // Balance
  ];
  const LAST = 6;
  const font = (extra: Partial<ExcelJSNS.Font> = {}): Partial<ExcelJSNS.Font> => ({
    name: "Calibri",
    size: 10,
    color: { argb: INK },
    ...extra,
  });

  // ---- top block
  const r1 = ws.addRow([]);
  r1.getCell(1).value = {
    richText: [
      { text: "Fusion", font: font({ bold: true, size: 20 }) },
      { text: "Pro", font: font({ bold: true, size: 20, color: { argb: RED } }) },
    ],
  };
  r1.height = 28;
  const lines = report.rowCount;
  const accountsN = report.blocks.length;
  r1.getCell(LAST).value = `Generated ${formatDay(input.generated)}`;
  r1.getCell(LAST).font = font({ size: 9, color: { argb: GREY } });
  r1.getCell(LAST).alignment = { horizontal: "right", vertical: "middle" };

  const r2 = ws.addRow([]);
  r2.getCell(1).value = "General Ledger";
  r2.getCell(1).font = font({ bold: true, size: 22 });
  r2.height = 32;
  r2.getCell(LAST).value = `${lines} line${lines === 1 ? "" : "s"} in ${accountsN} account${accountsN === 1 ? "" : "s"}`;
  r2.getCell(LAST).font = font({ size: 9, color: { argb: GREY } });
  r2.getCell(LAST).alignment = { horizontal: "right", vertical: "middle" };

  const r3 = ws.addRow([]);
  r3.getCell(1).value = periodLabel(input.from, input.to);
  r3.getCell(1).font = font({ size: 11 });

  const r4 = ws.addRow([]);
  r4.getCell(1).value = "All amounts in KES";
  r4.getCell(1).font = font({ size: 9, color: { argb: GREY } });

  const filterText = `Filters: ${input.filters.length ? input.filters.join("  ·  ") : "none"}`;
  const r5 = ws.addRow([]);
  ws.mergeCells(r5.number, 1, r5.number, LAST);
  r5.getCell(1).value = filterText;
  r5.getCell(1).font = font({ size: 9 });
  r5.getCell(1).alignment = { wrapText: true, vertical: "top" };
  r5.height = Math.max(14, Math.ceil(filterText.length / 150) * 13);

  if (report.rowsFiltered) {
    const rf = ws.addRow([]);
    rf.getCell(1).value = "Rows filtered. Balances include all entries.";
    rf.getCell(1).font = font({ size: 9, color: { argb: GREY } });
  }

  // thin red line under the block
  const rule = ws.addRow([]);
  rule.height = 5;
  for (let c = 1; c <= LAST; c++) {
    rule.getCell(c).border = { bottom: { style: "thin", color: { argb: RED } } };
  }
  ws.addRow([]).height = 8;

  // ---- one block per account
  const darkLine = { style: "thin" as const, color: { argb: INK } };
  const hair = { style: "hair" as const, color: { argb: HAIRLINE } };

  for (const b of report.blocks) {
    // grey band across all columns
    const band = ws.addRow([]);
    band.height = 20;
    for (let c = 1; c <= LAST; c++) {
      band.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
    }
    band.getCell(1).value = `${b.account.code}  ${b.account.name}`;
    band.getCell(1).font = font({ bold: true, size: 11 });
    band.getCell(1).alignment = { vertical: "middle" };

    // header row
    const head = ws.addRow(["DATE", "REFERENCE", "DESCRIPTION", "DEBIT", "CREDIT", "BALANCE"]);
    for (let c = 1; c <= LAST; c++) {
      const cell = head.getCell(c);
      cell.font = font({ bold: true, size: 8, color: { argb: GREY } });
      cell.border = { bottom: darkLine };
      cell.alignment = { horizontal: c >= 4 ? "right" : "left", vertical: "middle" };
    }

    // opening balance (italic, grey)
    const open = ws.addRow([]);
    open.getCell(3).value = "Opening balance";
    open.getCell(6).value = units(b.opening);
    open.getCell(6).numFmt = FMT_BALANCE;
    for (let c = 1; c <= LAST; c++) {
      open.getCell(c).font = font({ italic: true, color: { argb: GREY } });
      open.getCell(c).border = { bottom: hair };
      open.getCell(c).alignment = { vertical: "top", horizontal: c >= 4 ? "right" : "left" };
    }

    // entries
    for (const r of b.rows) {
      const row = ws.addRow([]);
      const d = ymdToDate(r.line.entry_date);
      row.getCell(1).value = d ?? r.line.entry_date;
      row.getCell(1).numFmt = FMT_DATE;
      row.getCell(2).value = r.line.reference ?? "";
      row.getCell(3).value = r.line.description ?? "";
      row.getCell(4).value = units(r.debit);
      row.getCell(5).value = units(r.credit);
      row.getCell(6).value = units(r.balance);
      row.getCell(4).numFmt = FMT_AMOUNT_BLANK_ZERO;
      row.getCell(5).numFmt = FMT_AMOUNT_BLANK_ZERO;
      row.getCell(6).numFmt = FMT_BALANCE;
      for (let c = 1; c <= LAST; c++) {
        const cell = row.getCell(c);
        cell.font = font(c === 2 ? { color: { argb: GREY } } : {});
        cell.border = { bottom: hair };
        cell.alignment = {
          vertical: "top",
          horizontal: c >= 4 ? "right" : "left",
          wrapText: c === 3 || c === 2,
        };
      }
    }

    // closing balance (bold, line above and below)
    const close = ws.addRow([]);
    close.getCell(3).value = "Closing balance";
    close.getCell(4).value = units(b.periodDebit);
    close.getCell(5).value = units(b.periodCredit);
    close.getCell(6).value = units(b.closing);
    close.getCell(4).numFmt = FMT_AMOUNT_BLANK_ZERO;
    close.getCell(5).numFmt = FMT_AMOUNT_BLANK_ZERO;
    close.getCell(6).numFmt = FMT_BALANCE;
    for (let c = 1; c <= LAST; c++) {
      close.getCell(c).font = font({ bold: true });
      close.getCell(c).border = { top: darkLine, bottom: darkLine };
      close.getCell(c).alignment = { vertical: "top", horizontal: c >= 4 ? "right" : "left" };
    }

    ws.addRow([]); // clear space before the next account
  }

  if (report.blocks.length === 0) {
    const none = ws.addRow([]);
    none.getCell(1).value = "No ledger activity matches these filters.";
    none.getCell(1).font = font({ size: 10.5 });
    ws.addRow([]);
  }

  // ---- grand total and balance check
  const gt = ws.addRow([]);
  gt.getCell(1).value = "Grand total for the period";
  gt.getCell(4).value = units(report.totals.debit);
  gt.getCell(5).value = units(report.totals.credit);
  gt.getCell(4).numFmt = "#,##0.00";
  gt.getCell(5).numFmt = "#,##0.00";
  for (let c = 1; c <= LAST; c++) {
    gt.getCell(c).font = font({ bold: true });
    gt.getCell(c).border = { top: darkLine, bottom: { style: "thin", color: { argb: HAIRLINE } } };
    gt.getCell(c).alignment = { vertical: "middle", horizontal: c >= 4 ? "right" : "left" };
  }
  gt.height = 20;

  const check = report.ledgerCheck;
  const diff = check.debit - check.credit;
  const chk = ws.addRow([]);
  ws.mergeCells(chk.number, 1, chk.number, LAST);
  chk.getCell(1).value =
    diff === 0
      ? `Check: debits equal credits (${(check.debit / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`
      : `WARNING: debits and credits differ by ${(Math.abs(diff) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. The ledger is out of balance.`;
  chk.getCell(1).font = font({ bold: true, size: 10, color: { argb: diff === 0 ? GREEN : RED } });
  chk.height = 18;
  if (report.rowsFiltered || input.filters.length > 0) {
    const note = ws.addRow([]);
    ws.mergeCells(note.number, 1, note.number, LAST);
    note.getCell(1).value =
      "The check covers every account and entry in the period, whatever filters are applied.";
    note.getCell(1).font = font({ size: 8, color: { argb: GREY } });
  }
}

// ---------------------------------------------------------------- sheet 2: flat data table

export const DATA_HEADERS = [
  "Account code",
  "Account name",
  "Date",
  "Reference",
  "Description",
  "Source",
  "Debit",
  "Credit",
  "Running balance",
] as const;

function buildDataSheet(wb: ExcelJSNS.Workbook, report: GlReport) {
  const ws = wb.addWorksheet("Data", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { width: 14 },
    { width: 32 },
    { width: 12 },
    { width: 24 },
    { width: 60 },
    { width: 20 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
  ];

  // Built once, in memory: one row per listed entry, no opening/closing/blank rows.
  const rows: (string | number | Date | null)[][] = [];
  for (const b of report.blocks) {
    for (const r of b.rows) {
      rows.push([
        b.account.code,
        b.account.name,
        ymdToDate(r.line.entry_date),
        r.line.reference ?? "",
        r.line.description ?? "",
        r.line.source_type ?? "",
        units(r.debit),
        units(r.credit),
        units(r.balance),
      ]);
    }
  }

  if (rows.length === 0) {
    // An Excel Table needs at least one row; with nothing to list, write the headers only.
    ws.addRow([...DATA_HEADERS]).font = { bold: true };
    return;
  }

  ws.addTable({
    name: "GeneralLedgerData",
    ref: "A1",
    headerRow: true,
    totalsRow: false,
    style: { theme: "TableStyleMedium2", showRowStripes: true },
    columns: DATA_HEADERS.map((name) => ({ name, filterButton: true })),
    rows,
  });

  for (let i = 0; i < rows.length; i++) {
    const row = ws.getRow(i + 2);
    row.getCell(3).numFmt = "yyyy-mm-dd";
    row.getCell(7).numFmt = "#,##0.00";
    row.getCell(8).numFmt = "#,##0.00";
    row.getCell(9).numFmt = "#,##0.00";
  }
}
