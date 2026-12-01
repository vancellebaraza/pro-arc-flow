// Client-side Project Accounts PDF for one project. Same look as the Project P&L and General Ledger
// PDFs: jsPDF + jspdf-autotable loaded by dynamic import, red accent, hairline rules, A4 landscape,
// "Page X of Y" footer, Prepared / Reviewed / Approved by lines. The logo is drawn at its natural
// proportions. Every figure is the one shown on screen.
import type { CellHookData } from "jspdf-autotable";
import { formatDay } from "./generalLedger";
import { kes, lineTotals, marginText, revenueSplit, statusText, type PnlLine } from "./projectPnl";
import { adjustmentsPdfTable } from "./journalAdjustmentsPdf";
import { stageText, sumMoney, type ProjectAccounts } from "./projectAccounts";
import { loadLogo } from "./projectPnlPdf";

type RGB = [number, number, number];
const RED: RGB = [200, 32, 43];
const INK: RGB = [26, 26, 26];
const GREY: RGB = [107, 107, 107];
const GREEN: RGB = [21, 128, 61];
const HAIRLINE: RGB = [226, 226, 226];
const SOFT: RGB = [246, 246, 244];

type PdfLogo = { data: string; w: number; h: number } | null;
type PdfLibraries = [typeof import("jspdf"), typeof import("jspdf-autotable")];

let pdfLibrariesPromise: Promise<PdfLibraries> | null = null;
let logoPromise: Promise<PdfLogo> | null = null;

function loadPdfLibraries(): Promise<PdfLibraries> {
  if (!pdfLibrariesPromise) {
    pdfLibrariesPromise = Promise.all([import("jspdf"), import("jspdf-autotable")]).catch((error: unknown) => {
      pdfLibrariesPromise = null;
      throw error;
    });
  }
  return pdfLibrariesPromise;
}

function loadCachedLogo(): Promise<PdfLogo> {
  if (!logoPromise) {
    logoPromise = loadLogo().then(
      (logo) => {
        if (!logo) logoPromise = null;
        return logo;
      },
      (error: unknown) => {
        logoPromise = null;
        throw error;
      },
    );
  }
  return logoPromise;
}

const PAGE_W = 297;
const LEFT = 14;
const RIGHT = PAGE_W - 14;
const FOOTER_RULE_Y = 195;
const CONTENT_BOTTOM = 188;
const TOP = 16;

export interface ProjectAccountsPdfInput {
  data: ProjectAccounts;
  /** ISO date the report was generated (Nairobi). */
  generated: string;
}

export async function buildProjectAccountsPdf(
  input: ProjectAccountsPdfInput,
): Promise<{ blob: Blob; pages: number }> {
  const [[{ jsPDF }, { default: autoTable }], logo] = await Promise.all([loadPdfLibraries(), loadCachedLogo()]);
  const { data } = input;
  const d = data.detail;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const finalY = () =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;

  // ---- header: logo top left (fitted inside a box, never stretched)
  const BOX_W = 62;
  const BOX_H = 16;
  if (logo) {
    const scale = Math.min(BOX_W / logo.w, BOX_H / logo.h);
    const fmt = logo.data.startsWith("data:image/png") ? "PNG" : "JPEG";
    doc.addImage(logo.data, fmt, LEFT, TOP - 4, logo.w * scale, logo.h * scale);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(...INK);
    doc.text("Fusion", LEFT, TOP + 6);
    doc.setTextColor(...RED);
    doc.text("Pro", LEFT + doc.getTextWidth("Fusion"), TOP + 6);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text(`Generated ${formatDay(input.generated)}`, RIGHT, TOP, { align: "right" });
  doc.text("All amounts in KES", RIGHT, TOP + 5, { align: "right" });

  let y = TOP + BOX_H + 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...INK);
  doc.text("Project Accounts", LEFT, y);
  y += 7;
  doc.setFontSize(12);
  doc.text(`${d.project.job_number ?? "No job number"}  ·  ${d.project.title ?? "Untitled project"}`, LEFT, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text(
    [
      d.project.location,
      `Stage: ${stageText(d.project.status)}${d.project.on_hold ? " (on hold)" : ""}`,
      data.clientName && `Client: ${data.clientName}`,
      data.billTo && `Bill to: ${data.billTo}`,
    ]
      .filter(Boolean)
      .join("  ·  "),
    LEFT,
    y,
    { maxWidth: RIGHT - LEFT },
  );
  y += 3.5;
  doc.setFillColor(...RED);
  doc.rect(LEFT, y, 18, 0.7, "F");
  y += 6;

  // ---- figures: one row of seven boxes
  const split = revenueSplit(d, "-");
  const cards: { label: string; value: string; sub?: string | string[]; color?: RGB }[] = [
    { label: "REVENUE", value: kes(d.revenue), sub: split ?? "before VAT" },
    { label: "COSTS", value: kes(d.costs), sub: d.pending_costs > 0 ? `+ ${kes(d.pending_costs)} pending` : "approved bills" },
    { label: "PROFIT", value: kes(d.profit), sub: `Margin ${marginText(d.margin_pct)}`, color: d.profit < 0 ? RED : GREEN },
    { label: "RECEIVED", value: kes(d.received), sub: "from client" },
    { label: "OWED BY CLIENT", value: kes(d.receivable) },
    { label: "OWED TO VENDORS", value: kes(d.payable) },
    { label: "CASH POSITION", value: kes(d.cash_position), color: d.cash_position < 0 ? RED : undefined },
  ];
  const GAP = 2.5;
  const cardW = (RIGHT - LEFT - GAP * (cards.length - 1)) / cards.length;
  const CARD_H = split ? 22 : 19;
  cards.forEach((c, i) => {
    const x = LEFT + i * (cardW + GAP);
    doc.setFillColor(...SOFT);
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, y, cardW, CARD_H, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(...GREY);
    doc.text(c.label, x + 2.5, y + 5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(...(c.color ?? INK));
    doc.text(c.value, x + 2.5, y + 11.5);
    if (c.sub) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(...GREY);
      doc.text(c.sub, x + 2.5, y + 16);
    }
  });
  y += CARD_H + 7;

  // ---- tables
  const tableBase = {
    margin: { left: LEFT, right: PAGE_W - RIGHT, top: TOP, bottom: 14 },
    theme: "plain" as const,
    showHead: "everyPage" as const,
    showFoot: "lastPage" as const,
    rowPageBreak: "avoid" as const,
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: INK,
      cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
      lineColor: HAIRLINE,
      lineWidth: { bottom: 0.2 },
      valign: "top" as const,
      overflow: "linebreak" as const,
    },
    headStyles: {
      fontSize: 7,
      fontStyle: "normal" as const,
      textColor: GREY,
      lineColor: INK,
      lineWidth: { bottom: 0.3 },
    },
    footStyles: {
      fontStyle: "bold" as const,
      textColor: INK,
      fillColor: [255, 255, 255] as RGB,
      lineColor: INK,
      lineWidth: { top: 0.3 },
    },
  };

  const heading = (text: string) => {
    if (y + 30 > CONTENT_BOTTOM) {
      doc.addPage();
      y = TOP;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text(text, LEFT, y);
    y += 3;
  };

  /** One section: heading, head row, body rows (or an empty note), subtotal row. Numbers right-aligned. */
  function section(opts: {
    title: string;
    head: string[];
    /** Indexes of columns holding amounts. */
    amountCols: number[];
    rows: (string | { content: string; styles: Record<string, unknown> })[][];
    foot: (string | number)[];
    empty: string;
    footSpan: number;
  }) {
    heading(opts.title);
    const n = opts.head.length;
    const body =
      opts.rows.length === 0
        ? [[{ content: opts.empty, colSpan: n, styles: { textColor: GREY, fontStyle: "italic" } }]]
        : opts.rows;
    const colStyles: Record<number, { halign: "right" }> = {};
    opts.amountCols.forEach((c) => (colStyles[c] = { halign: "right" }));
    const foot = [
      { content: String(opts.foot[0]), colSpan: opts.footSpan },
      ...opts.foot.slice(opts.footSpan).map((v) => String(v)),
    ];
    autoTable(doc, {
      ...tableBase,
      startY: y,
      head: [opts.head],
      body,
      foot: [foot],
      columnStyles: colStyles,
      didParseCell: (h: CellHookData) => {
        const col = h.column.index;
        if (h.section === "head" && opts.amountCols.includes(col)) h.cell.styles.halign = "right";
        if (h.section === "foot" && col !== 0) h.cell.styles.halign = "right";
      },
    } as never);
    y = finalY() + 8;
  }

  const tone = (n: number): RGB => (n < 0 ? RED : n > 0 ? GREEN : INK);

  // Quoted vs actual
  const lt = lineTotals(data.lines);
  const showEng = data.lines.some((l) => l.engineer_actual !== null);
  section({
    title: "Quoted vs actual",
    head: ["SECTION", "QUOTED", "ACTUAL (BILLS)", "PROFIT / LOSS", ...(showEng ? ["ENGINEER'S ACTUAL"] : [])],
    amountCols: [1, 2, 3, ...(showEng ? [4] : [])],
    rows: data.lines.map((l) => [
      l.description,
      kes(l.quoted),
      kes(l.actual),
      { content: kes(l.profit), styles: { fontStyle: "bold", textColor: tone(l.profit) } },
      ...(showEng ? [{ content: l.engineer_actual === null ? "—" : kes(l.engineer_actual), styles: { textColor: GREY, fontSize: 7.5 } }] : []),
    ]),
    foot: ["Total", kes(lt.quoted), kes(lt.actual), kes(lt.profit), ...(showEng ? [lt.engineer_actual === null ? "—" : kes(lt.engineer_actual)] : [])],
    footSpan: 1,
    empty: "No quotation sections for this project.",
  });

  // Invoices
  const invSum = (f: (i: (typeof d.invoices)[number]) => number) => sumMoney(d.invoices.map(f));
  section({
    title: "Invoices",
    head: ["INVOICE", "DATE", "STATUS", "SUBTOTAL", "VAT", "TOTAL", "RECEIVED", "BALANCE"],
    amountCols: [3, 4, 5, 6, 7],
    rows: d.invoices.map((i) => [
      i.invoice_number,
      formatDay(i.issue_date),
      statusText(i.status),
      kes(i.subtotal),
      kes(i.vat),
      kes(i.total),
      kes(i.received),
      kes(sumMoney([i.total, -i.received])),
    ]),
    foot: [
      "Subtotal",
      kes(invSum((i) => i.subtotal)),
      kes(invSum((i) => i.vat)),
      kes(invSum((i) => i.total)),
      kes(invSum((i) => i.received)),
      kes(sumMoney([invSum((i) => i.total), -invSum((i) => i.received)])),
    ],
    footSpan: 3,
    empty: "No invoices for this project.",
  });

  // Client payments
  section({
    title: "Client payments",
    head: ["DATE", "METHOD", "REFERENCE", "INVOICE", "AMOUNT"],
    amountCols: [4],
    rows: data.clientPayments.map((p) => [
      formatDay(p.date),
      p.method?.replace(/_/g, " ") ?? "—",
      p.reference || "—",
      p.invoice_number,
      kes(p.amount),
    ]),
    foot: ["Subtotal", kes(sumMoney(data.clientPayments.map((p) => p.amount)))],
    footSpan: 4,
    empty: "No payments received against these invoices.",
  });

  // Bills
  section({
    title: "Bills",
    head: ["BILL", "DATE", "VENDOR", "SECTION", "ACCOUNT", "STATUS", "AMOUNT", "PAID"],
    amountCols: [6, 7],
    rows: data.bills.map((b) => [
      b.bill_number ?? "—",
      formatDay(b.bill_date),
      b.vendor,
      b.section,
      b.account,
      statusText(b.status),
      kes(b.amount),
      kes(b.paid),
    ]),
    foot: ["Subtotal", kes(sumMoney(data.bills.map((b) => b.amount))), kes(sumMoney(data.bills.map((b) => b.paid)))],
    footSpan: 6,
    empty: "No bills for this project.",
  });

  // Vendor payments
  section({
    title: "Vendor payments",
    head: ["DATE", "PAYEE", "METHOD", "ACCOUNT", "AMOUNT"],
    amountCols: [4],
    rows: data.vendorPayments.map((p) => [
      formatDay(p.date),
      p.payee,
      p.method?.replace(/_/g, " ") ?? "—",
      p.account,
      kes(p.amount),
    ]),
    foot: ["Subtotal", kes(sumMoney(data.vendorPayments.map((p) => p.amount)))],
    footSpan: 4,
    empty: "No payments made against these bills.",
  });

  heading("Journal adjustments");
  autoTable(doc, { ...tableBase, startY: y, ...adjustmentsPdfTable(d.adjustments) } as never);
  y = finalY() + 8;

  // ---- sign-off lines, kept together on one page
  if (y + 22 > CONTENT_BOTTOM) {
    doc.addPage();
    y = TOP + 6;
  }
  const colW = (RIGHT - LEFT - 20) / 3;
  ["Prepared by", "Reviewed by", "Approved by"].forEach((label, i) => {
    const x = LEFT + i * (colW + 10);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.3);
    doc.line(x, y + 10, x + colW, y + 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(label, x, y + 15);
    doc.setTextColor(...GREY);
    doc.setFontSize(7.5);
    doc.text("Name, signature and date", x, y + 19);
  });

  // ---- footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, FOOTER_RULE_Y, RIGHT, FOOTER_RULE_Y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    doc.text(
      `FusionPro Accounting  ·  Project Accounts  ·  ${d.project.job_number ?? ""} ${d.project.title ?? ""}`.trim(),
      LEFT,
      201,
    );
    doc.text(`Page ${p} of ${pages}`, RIGHT, 201, { align: "right" });
  }

  return { blob: doc.output("blob"), pages };
}

export interface QuotedVsActualPdfInput {
  data: ProjectAccounts;
  lines: PnlLine[];
  selectedLine?: PnlLine;
  generated: string;
}

interface QuotedLine {
  description: string;
  unit: string;
  qty: string;
  unitCost: number | null;
  amount: number;
}

export async function buildQuotedVsActualPdf(
  input: QuotedVsActualPdfInput,
): Promise<{ blob: Blob; pages: number }> {
  const [[{ jsPDF }, { default: autoTable }], logo] = await Promise.all([loadPdfLibraries(), loadCachedLogo()]);
  const { data } = input;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const finalY = () =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
  const jobNumber = data.detail.project.job_number ?? "No job number";
  const projectTitle = data.detail.project.title ?? "Untitled project";
  const projectLabel = `${jobNumber}  ·  ${projectTitle}`;
  const safeItems = [...data.quotationItems].sort((a, b) => a.sort_order - b.sort_order);
  const filteredBills = data.bills.filter((bill) => bill.status.toLowerCase() !== "void");
  const summaryLines = input.selectedLine ? [input.selectedLine] : input.lines;
  const isAll = !input.selectedLine;
  const FOOTER_RULE_Y = 195;
  const LEFT = 14;
  const RIGHT = 283;
  const TOP = 15;
  const RED: RGB = [200, 32, 43];
  const INK: RGB = [26, 26, 26];
  const GREY: RGB = [107, 107, 107];
  const GREEN: RGB = [21, 128, 61];
  const HAIRLINE: RGB = [226, 226, 226];

  function drawHeader(sectionName: string) {
    if (logo) {
      const scale = Math.min(62 / logo.w, 16 / logo.h);
      const fmt = logo.data.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(logo.data, fmt, LEFT, TOP - 3, logo.w * scale, logo.h * scale);
    } else {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.setTextColor(...INK);
      doc.text("Fusion", LEFT, TOP + 6);
      doc.setTextColor(...RED);
      doc.text("Pro", LEFT + doc.getTextWidth("Fusion"), TOP + 6);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...GREY);
    doc.text(`Generated ${formatDay(input.generated)}`, RIGHT, TOP, { align: "right" });
    doc.text("All amounts in KES", RIGHT, TOP + 5, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...INK);
    doc.text(projectLabel, LEFT, TOP + 22, { maxWidth: RIGHT - LEFT });
    doc.setFontSize(15);
    doc.text(sectionName, LEFT, TOP + 31, { maxWidth: RIGHT - LEFT });
    doc.setFillColor(...RED);
    doc.rect(LEFT, TOP + 36, 18, 0.7, "F");
  }

  const tableBase = {
    margin: { left: LEFT, right: 14, top: 57, bottom: 14 },
    theme: "plain" as const,
    showHead: "everyPage" as const,
    rowPageBreak: "avoid" as const,
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: INK,
      cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
      lineColor: HAIRLINE,
      lineWidth: { bottom: 0.2 },
      valign: "top" as const,
      overflow: "linebreak" as const,
    },
    headStyles: {
      fontSize: 7,
      fontStyle: "normal" as const,
      textColor: GREY,
      lineColor: INK,
      lineWidth: { bottom: 0.3 },
    },
    footStyles: {
      fontStyle: "bold" as const,
      textColor: INK,
      fillColor: [255, 255, 255] as RGB,
      lineColor: INK,
      lineWidth: { top: 0.3 },
    },
  };

  const tone = (amount: number): RGB => (amount < 0 ? RED : amount > 0 ? GREEN : INK);
  const drawFooter = () => {
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...HAIRLINE);
      doc.setLineWidth(0.2);
      doc.line(LEFT, FOOTER_RULE_Y, RIGHT, FOOTER_RULE_Y);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...GREY);
      doc.text(`FusionPro Accounting  ·  Quoted vs actual  ·  ${jobNumber} ${projectTitle}`, LEFT, 201);
      doc.text(`Page ${page} of ${pages}`, RIGHT, 201, { align: "right" });
    }
  };

  function quoteLinesFor(line: PnlLine): QuotedLine[] | null {
    if (line.line_key === "other") return null;
    if (line.line_key === "labour") {
      return [{ description: "Labour", unit: "—", qty: "—", unitCost: null, amount: line.quoted }];
    }
    const selected = safeItems.find((item) => item.id === line.line_key);
    if (!selected) return [];
    const following = safeItems.slice(safeItems.indexOf(selected) + 1);
    const nextSubtitle = following.findIndex((item) => item.type?.toLowerCase() === "subtitle");
    const rows =
      selected.type?.toLowerCase() === "subtitle"
        ? nextSubtitle < 0
          ? following
          : following.slice(0, nextSubtitle)
        : [selected];
    return rows.map((item) => ({
      description: item.description,
      unit: item.unit ?? "—",
      qty: String(item.qty),
      unitCost: item.unit_cost,
      amount: item.amount,
    }));
  }

  function billsFor(line: PnlLine) {
    return filteredBills.filter((bill) =>
      line.line_key === "labour"
        ? bill.is_quoted_labour
        : line.line_key === "other"
          ? !bill.quotation_item_id && !bill.is_quoted_labour
          : bill.quotation_item_id === line.line_key,
    );
  }

  function table(
    sectionName: string,
    head: string[],
    body: (string | { content: string; styles: Record<string, unknown> })[][],
    foot: (string | number)[],
    amountCols: number[],
    startY: number,
    empty?: string,
  ) {
    const rows = body.length
      ? body
      : [[{ content: empty ?? "No rows", colSpan: head.length, styles: { textColor: GREY, fontStyle: "italic" } }]];
    const footRow = [{ content: String(foot[0]), colSpan: head.length - foot.length + 1 }, ...foot.slice(1).map(String)];
    autoTable(doc, {
      ...tableBase,
      startY,
      head: [head],
      body: rows,
      foot: [footRow],
      columnStyles: amountCols.reduce<Record<number, { halign: "right" }>>((styles, col) => {
        styles[col] = { halign: "right" };
        return styles;
      }, {}),
      didDrawPage: () => drawHeader(sectionName),
      didParseCell: (hook: CellHookData) => {
        if (hook.section === "head" && amountCols.includes(hook.column.index)) hook.cell.styles.halign = "right";
        if (hook.section === "foot" && hook.column.index > 0) hook.cell.styles.halign = "right";
      },
    } as never);
  }

  if (isAll) {
    const totals = lineTotals(summaryLines);
    const summaryRows = summaryLines.map((line) => [
      line.description,
      line.line_key === "other" ? "—" : kes(line.quoted),
      kes(line.actual),
      { content: kes(line.profit), styles: { fontStyle: "bold", textColor: tone(line.profit) } },
    ]);
    table(
      "Quoted vs actual summary",
      ["SECTION", "QUOTED", "ACTUAL (BILLS)", "PROFIT / LOSS"],
      summaryRows,
      ["Total", kes(totals.quoted), kes(totals.actual), kes(totals.profit)],
      [1, 2, 3],
      58,
      "No quotation sections for this project.",
    );
  }

  function sectionBlock(line: PnlLine, startY: number) {
    const quotes = quoteLinesFor(line);
    const billRows = billsFor(line).map((bill) => [
      formatDay(bill.bill_date),
      bill.vendor_is_petty ? bill.payee_name?.trim() || "Petty Cash" : bill.vendor,
      bill.description?.trim() || "—",
      statusText(bill.status),
      kes(bill.amount),
    ]);
    const quoteRows =
      quotes?.map((row) => [
        row.description,
        row.unit,
        row.qty,
        row.unitCost === null ? "—" : kes(row.unitCost),
        kes(row.amount),
      ]) ?? [];
    drawHeader(line.description);
    const gap = 3;
    const cardW = (RIGHT - LEFT - gap * 2) / 3;
    const cardY = startY;
    const summary = [
      { label: "QUOTED", value: line.line_key === "other" ? "—" : kes(line.quoted), color: INK },
      { label: "ACTUAL (BILLS)", value: kes(line.actual), color: INK },
      { label: "PROFIT / LOSS", value: kes(line.profit), color: tone(line.profit) },
    ];
    summary.forEach((card, index) => {
      const x = LEFT + index * (cardW + gap);
      doc.setFillColor(246, 246, 244);
      doc.setDrawColor(...HAIRLINE);
      doc.setLineWidth(0.2);
      doc.roundedRect(x, cardY, cardW, 19, 1.2, 1.2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...GREY);
      doc.text(card.label, x + 3, cardY + 6);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(...card.color);
      doc.text(card.value, x + 3, cardY + 14);
    });
    let y = cardY + 26;

    if (quotes !== null) {
      table(
        line.description,
        ["QUOTED LINES", "UNIT", "QTY", "UNIT COST", "AMOUNT"],
        quoteRows,
        ["Total", kes(sumMoney(quotes.map((row) => row.amount)))],
        [3, 4],
        y,
        "No quoted items listed.",
      );
      y = finalY() + 8;
    }

    table(
      line.description,
      ["DATE", "VENDOR", "DESCRIPTION", "STATUS", "AMOUNT"],
      billRows,
      ["Total", kes(sumMoney(billsFor(line).map((bill) => bill.amount)))],
      [4],
      y,
      "No bills tied yet",
    );
    return finalY() + 8;
  }

  if (input.selectedLine) {
    sectionBlock(input.selectedLine, 58);
  } else {
    for (const line of input.lines) {
      doc.addPage();
      sectionBlock(line, 58);
    }
  }

  drawFooter();
  return { blob: doc.output("blob"), pages: doc.getNumberOfPages() };
}
