// Client-side General Ledger PDF. Same method and look as the Trial Balance PDF: jsPDF with
// jspdf-autotable, loaded by dynamic import so they stay out of the main bundle, red #C8202B
// accent, hairline rules, "Page X of Y" footer. A4 landscape because the table has six columns.
import { balanceLabel, money, periodLabel, type GlReport } from "./generalLedger";

export interface GeneralLedgerPdfInput {
  report: GlReport;
  from: string;
  to: string;
  /** Human readable filter lines, e.g. "Source: Invoices". */
  filters: string[];
  /** ISO date the report was generated (Nairobi). */
  generated: string;
}

const RED: [number, number, number] = [200, 32, 43]; // #C8202B
const INK: [number, number, number] = [26, 26, 26];
const GREY: [number, number, number] = [107, 107, 107];
const GREEN: [number, number, number] = [21, 128, 61];
const HAIRLINE: [number, number, number] = [226, 226, 226];
const SOFT: [number, number, number] = [246, 246, 244];

// A4 landscape, millimetres.
const PAGE_W = 297;
const LEFT = 14;
const RIGHT = PAGE_W - 14;
const FOOTER_RULE_Y = 195;
const CONTENT_BOTTOM = 190;
const TOP = 18;

type Cell = string | { content: string; colSpan?: number; styles?: Record<string, unknown> };

export async function buildGeneralLedgerPdf(
  input: GeneralLedgerPdfInput,
): Promise<{ blob: Blob; pages: number }> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const { report } = input;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const finalY = () =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;

  // ---- header (first page only)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(...INK);
  doc.text("Fusion", LEFT, 22);
  const fusionW = doc.getTextWidth("Fusion");
  doc.setTextColor(...RED);
  doc.text("Pro", LEFT + fusionW, 22);

  doc.setFontSize(22);
  doc.setTextColor(...INK);
  doc.text("General Ledger", LEFT, 34);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(periodLabel(input.from, input.to), LEFT, 40.5);
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text("All amounts in KES", LEFT, 46);
  doc.setFillColor(...RED);
  doc.rect(LEFT, 49, 18, 0.7, "F");

  // right-hand meta
  doc.setFontSize(8.5);
  doc.text(`Generated ${input.generated}`, RIGHT, 22, { align: "right" });
  doc.text(`${report.rowCount} line${report.rowCount === 1 ? "" : "s"} in ${report.blocks.length} account${report.blocks.length === 1 ? "" : "s"}`, RIGHT, 27, { align: "right" });

  // filters applied
  const filterText = `Filters: ${input.filters.length ? input.filters.join("  ·  ") : "none"}`;
  const wrapped = doc.splitTextToSize(filterText, RIGHT - LEFT) as string[];
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  doc.text(wrapped, LEFT, 56);
  let y = 56 + wrapped.length * 4 + 2;
  if (report.rowsFiltered) {
    doc.setTextColor(...GREY);
    doc.text("Rows filtered. Balances include all entries.", LEFT, y);
    y += 5;
  }
  y += 3;

  // ---- one table per account
  // Estimated height of the account title, column head, opening row and one line.
  const MIN_BLOCK = 8 + 6 + 7 + 7;
  const HEAD: Cell[] = ["DATE", "REFERENCE", "DESCRIPTION", "DEBIT", "CREDIT", "BALANCE"];

  for (const b of report.blocks) {
    if (y + MIN_BLOCK > CONTENT_BOTTOM) {
      doc.addPage();
      y = TOP;
    }
    const body: Cell[][] = [];
    body.push([
      "",
      "",
      { content: "Opening balance", styles: { fontStyle: "italic", textColor: GREY } },
      "",
      "",
      { content: balanceLabel(b.opening), styles: { fontStyle: "italic", textColor: GREY } },
    ]);
    for (const r of b.rows) {
      body.push([
        r.line.entry_date,
        r.line.reference ?? "",
        r.line.description,
        money(r.debit, true),
        money(r.credit, true),
        balanceLabel(r.balance),
      ]);
    }
    const bold = { fontStyle: "bold", textColor: INK } as const;
    body.push([
      "",
      "",
      { content: "Closing balance", styles: bold },
      { content: money(b.periodDebit, true), styles: bold },
      { content: money(b.periodCredit, true), styles: bold },
      { content: balanceLabel(b.closing), styles: bold },
    ]);
    const lastIndex = body.length - 1;

    autoTable(doc, {
      startY: y,
      margin: { left: LEFT, right: PAGE_W - RIGHT, top: TOP, bottom: 12 },
      theme: "plain",
      // The account title lives in the head, so it repeats on a continuation page and can never be
      // left behind without its first row.
      head: [
        [
          {
            content: `${b.account.code}  ${b.account.name}`,
            colSpan: 6,
            styles: {
              fontStyle: "bold",
              fontSize: 10.5,
              textColor: INK,
              fillColor: SOFT,
              lineWidth: { bottom: 0 },
              cellPadding: { top: 2.6, bottom: 2.6, left: 3, right: 3 },
            },
          },
        ],
        HEAD,
      ] as never,
      body: body as never,
      showHead: "everyPage",
      rowPageBreak: "avoid",
      styles: {
        font: "helvetica",
        fontSize: 8.5,
        textColor: INK,
        cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
        lineColor: HAIRLINE,
        lineWidth: { bottom: 0.2 },
        valign: "top",
        overflow: "linebreak",
      },
      headStyles: {
        fontSize: 7,
        fontStyle: "normal",
        textColor: GREY,
        cellPadding: { top: 2, bottom: 2, left: 3, right: 3 },
        lineColor: INK,
        lineWidth: { bottom: 0.3 },
      },
      columnStyles: {
        0: { cellWidth: 22 },
        1: { cellWidth: 38, textColor: GREY },
        2: { cellWidth: "auto" },
        3: { cellWidth: 30, halign: "right" },
        4: { cellWidth: 30, halign: "right" },
        5: { cellWidth: 38, halign: "right" },
      },
      didParseCell: (d) => {
        if (d.section === "head" && d.row.index === 1 && d.column.index >= 3) {
          d.cell.styles.halign = "right";
        }
        if (d.section === "body" && d.row.index === lastIndex) {
          d.cell.styles.lineColor = INK as never;
          d.cell.styles.lineWidth = { top: 0.3, bottom: 0.3 } as never;
        }
      },
    });
    y = finalY() + 6;
  }

  if (report.blocks.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text("No ledger activity matches these filters.", LEFT, y + 4);
    y += 14;
  }

  // ---- grand totals and balance check (kept together on one page)
  const check = report.ledgerCheck;
  const diff = check.debit - check.credit;
  if (y + 30 > CONTENT_BOTTOM) {
    doc.addPage();
    y = TOP;
  }
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.3);
  doc.line(LEFT, y, RIGHT, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text("Grand total for the period", LEFT + 3, y + 6);
  doc.text(money(report.totals.debit), RIGHT - 38 - 30 - 3, y + 6, { align: "right" });
  doc.text(money(report.totals.credit), RIGHT - 38 - 3, y + 6, { align: "right" });
  doc.setLineWidth(0.2);
  doc.line(LEFT, y + 9, RIGHT, y + 9);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  if (diff === 0) {
    doc.setTextColor(...GREEN);
    doc.text(
      `Check: total debits equal total credits (${money(check.debit)}).`,
      LEFT + 3,
      y + 16,
    );
  } else {
    doc.setTextColor(...RED);
    doc.text(
      `WARNING: debits and credits differ by ${money(Math.abs(diff))}. The ledger is out of balance.`,
      LEFT + 3,
      y + 16,
    );
  }
  if (report.rowsFiltered || input.filters.length > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    doc.text(
      "The check covers every account and entry in the period, whatever filters are applied.",
      LEFT + 3,
      y + 21,
    );
  }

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
    doc.text(`FusionPro Accounting  ·  General Ledger  ·  ${periodLabel(input.from, input.to)}`, LEFT, 201);
    doc.text(`Page ${p} of ${pages}`, RIGHT, 201, { align: "right" });
  }

  return { blob: doc.output("blob"), pages };
}
