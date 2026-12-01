import { useEffect, useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadCsvFile, localDateStamp } from "@/lib/csv";
import { errorMessage } from "@/lib/errorMessage";
import { formatDay, nairobiToday } from "@/lib/generalLedger";
import { kes } from "@/lib/projectPnl";
import {
  buildStatement,
  loadStatementData,
  periodText,
  statementCsv,
  type StmtAdjustment,
  type StmtAllocation,
  type StmtInvoice,
} from "@/lib/clientStatement";

const num = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";

/** Client account pop-up: a customer statement with running balance and aged analysis. */
export function ClientStatementDialog({
  client,
  onClose,
}: {
  client: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const today = useMemo(() => nairobiToday(), []);
  const [data, setData] = useState<{
    invoices: StmtInvoice[];
    allocs: StmtAllocation[];
    adjustments: StmtAdjustment[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    setData(null);
    setError(null);
    setFrom("");
    setTo("");
    if (!client) return;
    let cancelled = false;
    loadStatementData(client.id)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = errorMessage(e, "Could not load the statement.");
        setError(msg);
        toast.error(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [client]);

  const stmt = useMemo(
    () =>
      data ? buildStatement(data.invoices, data.allocs, { from, to }, today, data.adjustments) : null,
    [data, from, to, today],
  );
  const slug = (client?.name ?? "client").replace(/[^\w]+/g, "-").toLowerCase();

  function exportCsv() {
    if (!stmt) return;
    downloadCsvFile(`${slug}-statement-${localDateStamp()}.csv`, statementCsv(stmt));
  }

  async function downloadPdf() {
    if (!stmt || !client || pdfBusy) return;
    setPdfBusy(true);
    try {
      const { buildStatementPdf } = await import("@/lib/clientStatementPdf");
      const { blob } = await buildStatementPdf({ clientName: client.name, statement: stmt, generated: today });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `FusionPro-Statement_${slug}_${localDateStamp()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e: unknown) {
      toast.error(errorMessage(e, "Could not build the PDF."));
    } finally {
      setPdfBusy(false);
    }
  }

  const aged = stmt?.aged;
  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{client?.name}</DialogTitle>
          <DialogDescription>Customer statement · {periodText(from, to)}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="stmt-from" className="text-xs">
                From
              </Label>
              <Input
                id="stmt-from"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
                className="h-8 w-40"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="stmt-to" className="text-xs">
                To
              </Label>
              <Input
                id="stmt-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
                className="h-8 w-40"
              />
            </div>
            {(from || to) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFrom("");
                  setTo("");
                }}
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={!stmt} onClick={exportCsv}>
              <Download className="mr-1 h-4 w-4" />
              Export CSV
            </Button>
            <Button variant="outline" size="sm" disabled={!stmt || pdfBusy} onClick={() => void downloadPdf()}>
              <FileText className="mr-1 h-4 w-4" />
              {pdfBusy ? "Building PDF…" : "Download PDF"}
            </Button>
          </div>
        </div>

        {error ? (
          <p className="text-sm text-red-600" role="alert">
            Could not load: {error}
          </p>
        ) : !stmt || !aged ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-xs" data-testid="statement-table">
                <thead>
                  <tr className="bg-muted text-left font-semibold uppercase tracking-wide text-foreground">
                    <th className="px-2 py-1.5">Date</th>
                    <th className="px-2 py-1.5">Txn no.</th>
                    <th className="px-2 py-1.5">Details</th>
                    <th className="px-2 py-1.5 text-right">Charges</th>
                    <th className="px-2 py-1.5 text-right">Payments</th>
                    <th className="px-2 py-1.5 text-right">R. Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b italic">
                    <td className="whitespace-nowrap px-2 py-1.5">{from ? formatDay(from) : ""}</td>
                    <td />
                    <td className="px-2 py-1.5">Opening Balance</td>
                    <td />
                    <td />
                    <td className={num}>{kes(stmt.opening)}</td>
                  </tr>
                  {stmt.rows.map((r, i) => (
                    <tr key={`${r.txn}-${i}`} className="border-b">
                      <td className="whitespace-nowrap px-2 py-1.5">{formatDay(r.date)}</td>
                      <td className="whitespace-nowrap px-2 py-1.5">{r.txn}</td>
                      <td className="px-2 py-1.5">{r.details}</td>
                      <td className={num}>{r.kind === "charge" ? kes(r.charge) : ""}</td>
                      <td className={num}>{r.kind === "payment" ? kes(r.payment) : ""}</td>
                      <td className={num}>{kes(r.balance)}</td>
                    </tr>
                  ))}
                  {stmt.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-2 py-3 text-muted-foreground">
                        No invoices, payments or adjustments in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td colSpan={3} className="px-2 py-1.5">
                      TOTALS
                    </td>
                    <td className={num}>{kes(stmt.charges)}</td>
                    <td className={num}>{kes(stmt.payments)}</td>
                    <td />
                  </tr>
                  <tr className="text-sm font-bold">
                    <td colSpan={5} className="px-2 py-1.5">
                      BALANCE DUE
                    </td>
                    <td className={num}>{kes(stmt.balanceDue)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="rounded-md border" data-testid="aged-analysis">
              <div className="flex items-center justify-between bg-muted px-3 py-1.5 text-xs">
                <span className="font-semibold uppercase tracking-wide">Aged analysis</span>
                <span className="text-muted-foreground">As at {formatDay(aged.asAt)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 p-3 text-xs sm:grid-cols-6">
                <div>
                  <div className="text-muted-foreground">LAST PAYMENT DATE</div>
                  <div className="mt-1 text-sm font-semibold">
                    {aged.lastPaymentDate ? formatDay(aged.lastPaymentDate) : "—"}
                  </div>
                  <div className="text-muted-foreground">{aged.lastPaymentAgo ?? ""}</div>
                </div>
                {(
                  [
                    ["TOTAL DUE", aged.total, true],
                    ["0-30 DAYS", aged.b0_30, false],
                    ["31-60 DAYS", aged.b31_60, false],
                    ["61-90 DAYS", aged.b61_90, false],
                    ["OVER 90 DAYS", aged.b90plus, false],
                  ] as const
                ).map(([label, value, strong]) => (
                  <div key={label} className="text-right">
                    <div className="text-muted-foreground">{label}</div>
                    <div className={`mt-1 text-sm tabular-nums ${strong ? "font-bold" : "font-semibold"}`}>
                      {kes(value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
