// Client-side Customer Statement PDF. Same look as the other report PDFs: jsPDF + autotable by
// dynamic import, red accent, logo top left at its own proportions, "Page X of Y" footer.
import type { CellHookData } from "jspdf-autotable";
import { formatDay } from "./generalLedger";
import { kes } from "./projectPnl";
import { loadLogo } from "./projectPnlPdf";
import { periodText, type Statement } from "./clientStatement";

const RED: [number, number, number] = [200, 32, 43];
const INK: [number, number, number] = [26, 26, 26];
const GREY: [number, number, number] = [107, 107, 107];
const HAIRLINE: [number, number, number] = [226, 226, 226];
const HEADFILL: [number, number, number] = [236, 236, 234];

const W = 210;
const LEFT = 12;
const RIGHT = W - 12;

export async function buildStatementPdf(input: {
  clientName: string;
  statement: Statement;
  generated: string;
}): Promise<{ blob: Blob; pages: number }> {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
    loadLogo(),
  ]);
  const s = input.statement;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const finalY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;

  if (logo) {
    const scale = Math.min(58 / logo.w, 15 / logo.h);
    doc.addImage(
      logo.data,
      logo.data.startsWith("data:image/png") ? "PNG" : "JPEG",
      LEFT,
      8,
      logo.w * scale,
      logo.h * scale,
    );
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...INK);
    doc.text("FusionPro", LEFT, 16);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text(`Generated ${formatDay(input.generated)}`, RIGHT, 12, { align: "right" });
  doc.text("All amounts in KES", RIGHT, 17, { align: "right" });

  let y = 31;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text("Customer Statement", LEFT, y);
  y += 7;
  doc.setFontSize(12);
  doc.text(input.clientName, LEFT, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text(`Period: ${periodText(s.from, s.to)}`, LEFT, y);
  y += 3;
  doc.setFillColor(...RED);
  doc.rect(LEFT, y, 16, 0.7, "F");
  y += 4;

  const bold = { fontStyle: "bold", textColor: INK } as const;
  autoTable(doc, {
    startY: y,
    margin: { left: LEFT, right: W - RIGHT, top: 14, bottom: 16 },
    theme: "plain",
    showHead: "everyPage",
    showFoot: "lastPage",
    rowPageBreak: "avoid",
    head: [["DATE", "TXN NO.", "DETAILS", "CHARGES", "PAYMENTS", "R. BALANCE"]],
    body: [
      [
        s.from ? formatDay(s.from) : "",
        "",
        { content: "Opening Balance", styles: { fontStyle: "italic" } },
        "",
        "",
        kes(s.opening),
      ],
      ...s.rows.map((r) => [
        formatDay(r.date),
        r.txn,
        r.details,
        r.kind === "charge" ? kes(r.charge) : "",
        r.kind === "payment" ? kes(r.payment) : "",
        kes(r.balance),
      ]),
    ],
    foot: [
      [
        { content: "TOTALS", colSpan: 3, styles: bold },
        { content: kes(s.charges), styles: bold },
        { content: kes(s.payments), styles: bold },
        "",
      ],
      [
        { content: "BALANCE DUE", colSpan: 5, styles: { ...bold, fontSize: 10 } },
        { content: kes(s.balanceDue), styles: { ...bold, fontSize: 10 } },
      ],
    ],
    styles: {
      font: "helvetica",
      fontSize: 8,
      textColor: INK,
      cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 },
      lineColor: HAIRLINE,
      lineWidth: { bottom: 0.2 },
      valign: "top",
      overflow: "linebreak",
    },
    headStyles: { fillColor: HEADFILL, fontSize: 7, fontStyle: "bold", textColor: INK },
    footStyles: { fillColor: [255, 255, 255], lineColor: INK, lineWidth: { top: 0.3 } },
    columnStyles: {
      0: { cellWidth: 23 },
      1: { cellWidth: 26 },
      2: { cellWidth: "auto" },
      3: { cellWidth: 24, halign: "right" },
      4: { cellWidth: 24, halign: "right" },
      5: { cellWidth: 26, halign: "right" },
    },
    didParseCell: (h: CellHookData) => {
      if ((h.section === "head" || h.section === "foot") && h.column.index >= 3) h.cell.styles.halign = "right";
    },
  } as never);
  y = finalY() + 8;

  // Aged analysis box (kept together on one page)
  const BOX_H = 36;
  if (y + BOX_H > 280) {
    doc.addPage();
    y = 16;
  }
  const a = s.aged;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.rect(LEFT, y, RIGHT - LEFT, BOX_H);
  doc.setFillColor(...HEADFILL);
  doc.rect(LEFT, y, RIGHT - LEFT, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text("AGED ANALYSIS", LEFT + 3, y + 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...GREY);
  doc.text(`As at ${formatDay(a.asAt)}`, RIGHT - 3, y + 5, { align: "right" });

  doc.setFontSize(7);
  doc.text("LAST PAYMENT DATE", LEFT + 3, y + 13);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text(a.lastPaymentDate ? formatDay(a.lastPaymentDate) : "—", LEFT + 3, y + 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...GREY);
  doc.text(a.lastPaymentAgo ?? "", LEFT + 3, y + 22.5);

  const cols: [string, string][] = [
    ["TOTAL DUE", kes(a.total)],
    ["0-30 DAYS", kes(a.b0_30)],
    ["31-60 DAYS", kes(a.b31_60)],
    ["61-90 DAYS", kes(a.b61_90)],
    ["OVER 90 DAYS", kes(a.b90plus)],
  ];
  const x0 = LEFT + 52;
  const cw = (RIGHT - 3 - x0) / cols.length;
  cols.forEach(([label, value], i) => {
    const x = x0 + (i + 1) * cw;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...GREY);
    doc.text(label, x, y + 13, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(i === 0 ? 10 : 9);
    doc.setTextColor(...INK);
    doc.text(value, x, y + 18.5, { align: "right" });
  });
  y += BOX_H + 12;

  // Sign-off lines
  if (y + 22 > 282) {
    doc.addPage();
    y = 20;
  }
  const colW = (RIGHT - LEFT - 16) / 3;
  ["Prepared by", "Reviewed by", "Approved by"].forEach((label, i) => {
    const x = LEFT + i * (colW + 8);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.3);
    doc.line(x, y + 8, x + colW, y + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(label, x, y + 12.5);
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...HAIRLINE);
    doc.setLineWidth(0.2);
    doc.line(LEFT, 286, RIGHT, 286);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    doc.text(`FusionPro Accounting  ·  Customer Statement  ·  ${input.clientName}`, LEFT, 291);
    doc.text(`Page ${p} of ${pages}`, RIGHT, 291, { align: "right" });
  }
  return { blob: doc.output("blob"), pages };
}
