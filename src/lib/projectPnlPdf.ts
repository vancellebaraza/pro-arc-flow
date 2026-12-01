// Client-side Project P&L PDF for one project. Same method and look as the General Ledger PDF:
// jsPDF + jspdf-autotable loaded by dynamic import, red #C8202B accent, hairline rules, A4
// landscape, "Page X of Y" footer. The logo is the same image the other PDFs use, drawn at its
// natural proportions. Every figure is the one the database returned.
import type { CellHookData } from "jspdf-autotable";
import { formatDay } from "./generalLedger";
import {
  kes,
  lineTotals,
  marginText,
  profitRule,
  revenueSplit,
  statusText,
  type PnlDetail,
  type PnlLine,
} from "./projectPnl";
import { adjustmentsPdfTable } from "./journalAdjustmentsPdf";

const RED: [number, number, number] = [200, 32, 43];
const INK: [number, number, number] = [26, 26, 26];
const GREY: [number, number, number] = [107, 107, 107];
const GREEN: [number, number, number] = [21, 128, 61];
const HAIRLINE: [number, number, number] = [226, 226, 226];
const SOFT: [number, number, number] = [246, 246, 244];

const PAGE_W = 297;
const LEFT = 14;
const RIGHT = PAGE_W - 14;
const FOOTER_RULE_Y = 195;
const CONTENT_BOTTOM = 188;
const TOP = 16;
const LOGO_URL = "/pdf-header-logo.jpeg";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function loadLogo(): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return null;
    const blob = await res.blob();
    const data = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => reject(new Error("logo"));
      img.src = data;
    });
    return dims.w > 0 && dims.h > 0 ? { data, ...dims } : null;
  } catch {
    return null; // The report is still valid without the logo.
  }
}

export interface ProjectPnlPdfInput {
  detail: PnlDetail;
  lines: PnlLine[];
  /** ISO date the report was generated (Nairobi). */
  generated: string;
}

export async function buildProjectPnlPdf(
  input: ProjectPnlPdfInput,
): Promise<{ blob: Blob; pages: number }> {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    loadLogo(),
  ]);
  const d = input.detail;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const finalY = () =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
  const period = `All activity up to ${formatDay(input.generated)}`;

  // ---- header: logo top left (fitted inside a box, never stretched)
  const BOX_W = 62;
  const BOX_H = 16;
  if (logo) {
    const scale = Math.min(BOX_W / logo.w, BOX_H / logo.h);
    const w = logo.w * scale;
    const h = logo.h * scale;
    const fmt = logo.data.startsWith("data:image/png") ? "PNG" : "JPEG";
    doc.addImage(logo.data, fmt, LEFT, TOP - 4, w, h);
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
  doc.text("Project P&L", LEFT, y);
  y += 7;
  doc.setFontSize(12);
  doc.text(`${d.project.job_number ?? "No job number"}  ·  ${d.project.title ?? "Untitled project"}`, LEFT, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  const meta = [d.project.location, `Status: ${statusText(d.project.status)}${d.project.on_hold ? " (on hold)" : ""}`]
    .filter(Boolean)
    .join("  ·  ");
  doc.text(meta, LEFT, y);
  y += 4.5;
  doc.text(`Period: ${period}`, LEFT, y);
  y += 3;
  doc.setFillColor(...RED);
  doc.rect(LEFT, y, 18, 0.7, "F");
  y += 6;

  // ---- figures: one row of seven boxes
  const split = revenueSplit(d, "-");
  const cards: { label: string; value: string; sub?: string | string[]; color?: [number, number, number] }[] = [
    { label: "REVENUE", value: kes(d.revenue), sub: split ?? "before VAT" },
    { label: "COSTS", value: kes(d.costs), sub: d.pending_costs > 0 ? `+ ${kes(d.pending_costs)} pending` : "approved bills" },
    {
      label: "PROFIT",
      value: kes(d.profit),
      sub: `Margin ${marginText(d.margin_pct)}`,
      color: d.profit < 0 ? RED : GREEN,
    },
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
  y += CARD_H + 5;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text(profitRule(d), LEFT, y);
  y += 7;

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
      fillColor: [255, 255, 255] as [number, number, number],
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

  // Quoted vs actual
  heading("Quoted vs actual");
  const lt = lineTotals(input.lines);
  // Engineer's actual is only worth a column when at least one section has a value.
  const showEng = input.lines.some((l) => l.engineer_actual !== null);
  const engCell = (v: number | null, bold = false) =>
    showEng ? [{ content: v === null ? "—" : kes(v), styles: { textColor: GREY, fontSize: 7.5, ...(bold ? { fontStyle: "bold" } : {}) } }] : [];
  autoTable(doc, {
    ...tableBase,
    startY: y,
    head: [["SECTION", "QUOTED", "ACTUAL (BILLS)", "PROFIT / LOSS", ...(showEng ? ["ENGINEER'S ACTUAL"] : [])]],
    body:
      input.lines.length === 0
        ? [[{ content: "No quotation sections for this project.", colSpan: showEng ? 5 : 4, styles: { textColor: GREY, fontStyle: "italic" } }]]
        : input.lines.map((l) => [
            l.description,
            kes(l.quoted),
            kes(l.actual),
            { content: kes(l.profit), styles: { fontStyle: "bold", textColor: l.profit < 0 ? RED : l.profit > 0 ? GREEN : INK } },
            ...engCell(l.engineer_actual),
          ]),
    foot: [[
      "Total",
      kes(lt.quoted),
      kes(lt.actual),
      { content: kes(lt.profit), styles: { textColor: lt.profit < 0 ? RED : lt.profit > 0 ? GREEN : INK } },
      ...engCell(lt.engineer_actual, true),
    ]],
    columnStyles: {
      1: { halign: "right" },
      2: { halign: "right" },
      3: { halign: "right" },
      4: { halign: "right" },
    },
    didParseCell: (h: CellHookData) => {
      if ((h.section === "head" || h.section === "foot") && h.column.index >= 1) h.cell.styles.halign = "right";
    },
  } as never);
  y = finalY() + 8;

  // Invoices
  heading("Invoices");
  const inv = d.invoices.filter((i) => i.status !== "void");
  const sumInv = (f: (i: (typeof inv)[number]) => number) => r2(inv.reduce((s, i) => s + f(i), 0));
  autoTable(doc, {
    ...tableBase,
    startY: y,
    head: [["INVOICE", "DATE", "STATUS", "SUBTOTAL", "VAT", "TOTAL", "RECEIVED"]],
    body:
      d.invoices.length === 0
        ? [[{ content: "No invoices for this project.", colSpan: 7, styles: { textColor: GREY, fontStyle: "italic" } }]]
        : d.invoices.map((i) => [
            i.invoice_number,
            formatDay(i.issue_date),
            statusText(i.status),
            kes(i.subtotal),
            kes(i.vat),
            kes(i.total),
            kes(i.received),
          ]),
    foot: [["Subtotal", "", "", kes(sumInv((i) => i.subtotal)), kes(sumInv((i) => i.vat)), kes(sumInv((i) => i.total)), kes(sumInv((i) => i.received))]],
    columnStyles: {
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
    },
    didParseCell: (h: CellHookData) => {
      if ((h.section === "head" || h.section === "foot") && h.column.index >= 3) h.cell.styles.halign = "right";
    },
  } as never);
  y = finalY() + 8;

  // Bills
  heading("Bills");
  const bl = d.bills.filter((b) => b.status !== "void");
  const sumBill = (f: (b: (typeof bl)[number]) => number) => r2(bl.reduce((s, b) => s + f(b), 0));
  autoTable(doc, {
    ...tableBase,
    startY: y,
    head: [["BILL", "DATE", "VENDOR", "DESCRIPTION", "ACCOUNT", "INVOICE", "STATUS", "AMOUNT", "PAID"]],
    body:
      d.bills.length === 0
        ? [[{ content: "No bills for this project.", colSpan: 9, styles: { textColor: GREY, fontStyle: "italic" } }]]
        : d.bills.map((b) => [
            b.bill_number ?? "—",
            formatDay(b.bill_date),
            b.vendor ?? "—",
            b.description ?? "",
            b.expense_account ?? "—",
            b.invoice_number ?? "—",
            statusText(b.status),
            kes(b.amount),
            kes(b.paid),
          ]),
    foot: [[{ content: "Subtotal (void bills excluded)", colSpan: 7 }, kes(sumBill((b) => b.amount)), kes(sumBill((b) => b.paid))]],
    columnStyles: { 7: { halign: "right" }, 8: { halign: "right" } },
    didParseCell: (h: CellHookData) => {
      if (h.section === "head" && h.column.index >= 7) h.cell.styles.halign = "right";
      if (h.section === "foot" && h.column.index >= 1) h.cell.styles.halign = "right";
    },
  } as never);
  y = finalY() + 6;

  y += 2;
  heading("Journal adjustments");
  autoTable(doc, { ...tableBase, startY: y, ...adjustmentsPdfTable(d.adjustments) } as never);
  y = finalY() + 6;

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
      `FusionPro Accounting  ·  Project P&L  ·  ${d.project.job_number ?? ""} ${d.project.title ?? ""}`.trim(),
      LEFT,
      201,
    );
    doc.text(`Page ${p} of ${pages}`, RIGHT, 201, { align: "right" });
  }

  return { blob: doc.output("blob"), pages };
}
