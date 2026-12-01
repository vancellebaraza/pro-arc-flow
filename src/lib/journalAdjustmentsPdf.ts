// The "Journal adjustments" table shared by the Project P&L and Project Accounts PDFs.
import type { CellHookData } from "jspdf-autotable";
import { formatDay } from "./generalLedger";
import { adjustmentTotals, kes, type PnlAdjustment } from "./projectPnl";

/** autoTable options for the table; the caller adds its own look and start position. */
export function adjustmentsPdfTable(adjustments: PnlAdjustment[]) {
  const totals = adjustmentTotals(adjustments);
  return {
    head: [["DATE", "REFERENCE", "DESCRIPTION", "INVOICE", "ACCOUNT", "DEBIT", "CREDIT"]],
    body:
      adjustments.length === 0
        ? [
            [
              {
                content: "No journal adjustments for this project.",
                colSpan: 7,
                styles: { textColor: [107, 107, 107], fontStyle: "italic" },
              },
            ],
          ]
        : // The entry is named on its first line only, so a long entry can break across pages.
          adjustments.flatMap((a) =>
            a.lines.map((l, j) => [
              j === 0 ? formatDay(a.entry_date) : "",
              j === 0 ? (a.reference ?? "—") : "",
              j === 0 ? a.description : "",
              j === 0 ? (a.invoice_number ?? "—") : "",
              l.memo ? `${l.account}\n${l.memo}` : l.account,
              l.debit ? kes(l.debit) : "",
              l.credit ? kes(l.credit) : "",
            ]),
          ),
    foot: [[{ content: "Total", colSpan: 5 }, kes(totals.debit), kes(totals.credit)]],
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 34 },
      3: { cellWidth: 28 },
      4: { cellWidth: 56 },
      5: { cellWidth: 28, halign: "right" as const },
      6: { cellWidth: 28, halign: "right" as const },
    },
    didParseCell: (h: CellHookData) => {
      if (h.section === "head" && h.column.index >= 5) h.cell.styles.halign = "right";
      if (h.section === "foot" && h.column.index > 0) h.cell.styles.halign = "right";
    },
  };
}
