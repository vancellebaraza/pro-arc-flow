import { Fragment } from "react";
import { formatDay } from "@/lib/generalLedger";
import { adjustmentTotals, kes, type PnlAdjustment } from "@/lib/projectPnl";

const num = "whitespace-nowrap p-2 text-right tabular-nums";

/** Manual journal entries tied to a project, one row per debit or credit line. */
export function JournalAdjustmentsTable({ adjustments }: { adjustments: PnlAdjustment[] }) {
  const totals = adjustmentTotals(adjustments);
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <th className="p-2 font-normal">Date</th>
            <th className="p-2 font-normal">Reference</th>
            <th className="p-2 font-normal">Description</th>
            <th className="p-2 font-normal">Invoice</th>
            <th className="p-2 font-normal">Account</th>
            <th className="p-2 text-right font-normal">Debit</th>
            <th className="p-2 text-right font-normal">Credit</th>
          </tr>
        </thead>
        <tbody>
          {adjustments.length === 0 && (
            <tr>
              <td colSpan={7} className="p-3 text-muted-foreground">
                No journal adjustments for this project.
              </td>
            </tr>
          )}
          {adjustments.map((a, i) => (
            <Fragment key={i}>
              {a.lines.map((l, j) => (
                <tr key={j} className={`align-top ${j === a.lines.length - 1 ? "border-b" : ""}`}>
                  {j === 0 && (
                    <>
                      <td rowSpan={a.lines.length} className="whitespace-nowrap p-2">
                        {formatDay(a.entry_date)}
                      </td>
                      <td rowSpan={a.lines.length} className="max-w-[12rem] break-words p-2">
                        {a.reference ?? "—"}
                      </td>
                      <td rowSpan={a.lines.length} className="p-2">
                        {a.description}
                      </td>
                      <td rowSpan={a.lines.length} className="whitespace-nowrap p-2">
                        {a.invoice_number ?? "—"}
                      </td>
                    </>
                  )}
                  <td className="p-2">
                    {l.account}
                    {l.memo && <div className="text-xs text-muted-foreground">{l.memo}</div>}
                  </td>
                  <td className={num}>{l.debit ? kes(l.debit) : ""}</td>
                  <td className={num}>{l.credit ? kes(l.credit) : ""}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        {adjustments.length > 0 && (
          <tfoot>
            <tr className="border-t-2 font-semibold">
              <td colSpan={5} className="p-2">
                Total
              </td>
              <td className={num}>{kes(totals.debit)}</td>
              <td className={num}>{kes(totals.credit)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
