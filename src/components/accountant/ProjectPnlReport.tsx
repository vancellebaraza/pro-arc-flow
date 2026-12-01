import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, FileText, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReportDateBar } from "@/components/accountant/ReportDateBar";
import { JournalAdjustmentsTable } from "@/components/accountant/JournalAdjustmentsTable";
import { downloadCsvFile, localDateStamp } from "@/lib/csv";
import { nairobiToday, periodLabel } from "@/lib/generalLedger";
import { errorMessage } from "@/lib/errorMessage";
import {
  filterSummary,
  kes,
  lineTotals,
  loadPnlDetail,
  loadPnlLines,
  loadPnlSummary,
  marginText,
  profitRule,
  revenueSplit,
  statusText,
  summaryCsv,
  totalsOf,
  type PnlDetail,
  type PnlLine,
  type PnlFilter,
  type PnlSummaryRow,
} from "@/lib/projectPnl";

const tone = (n: number) => (n < 0 ? "text-red-700" : n > 0 ? "text-green-700" : "");
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function Stat({
  label,
  value,
  sub,
  className = "",
}: {
  label: string;
  value: string;
  sub?: string;
  className?: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 whitespace-nowrap text-lg font-semibold tabular-nums ${className}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function DetailView({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const [detail, setDetail] = useState<PnlDetail | null>(null);
  const [lines, setLines] = useState<PnlLine[] | null>(null);
  const [linesError, setLinesError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setError(null);
    setLines(null);
    setLinesError(null);
    loadPnlLines(projectId)
      .then((l) => !cancelled && setLines(l))
      .catch((e: unknown) => {
        if (!cancelled) setLinesError(errorMessage(e, "Could not load quoted vs actual."));
      });
    loadPnlDetail(projectId)
      .then((d) => !cancelled && setDetail(d))
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = errorMessage(e, "Could not load this project's P&L.");
        setError(msg);
        toast.error(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function downloadPdf() {
    if (!detail || pdfBusy) return;
    setPdfBusy(true);
    try {
      const { buildProjectPnlPdf } = await import("@/lib/projectPnlPdf");
      const { blob } = await buildProjectPnlPdf({ detail, lines: lines ?? [], generated: nairobiToday() });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `FusionPro-Project-PnL_${(detail.project.job_number ?? "project").replace(/[^\w-]+/g, "-")}_${localDateStamp()}.pdf`;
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

  // Engineer's actual is only worth a column when at least one section has a value.
  const showEng = (lines ?? []).some((l) => l.engineer_actual !== null);
  const inv = useMemo(() => (detail?.invoices ?? []).filter((i) => i.status !== "void"), [detail]);
  const bills = useMemo(() => (detail?.bills ?? []).filter((b) => b.status !== "void"), [detail]);
  const sum = <T,>(rows: T[], f: (r: T) => number) => r2(rows.reduce((s, r) => s + f(r), 0));

  return (
    <Card className="fade-in">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={onBack}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              Back
            </Button>
            <div>
              <CardTitle>
                {detail ? `${detail.project.job_number ?? "—"} · ${detail.project.title ?? "Untitled project"}` : "Project P&L"}
              </CardTitle>
              {detail && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {[detail.project.location, statusText(detail.project.status) + (detail.project.on_hold ? " (on hold)" : "")]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          </div>
          <Button variant="outline" size="sm" disabled={!detail || pdfBusy} onClick={() => void downloadPdf()}>
            <FileText className="mr-1 h-4 w-4" />
            {pdfBusy ? "Building PDF…" : "Download PDF"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            Could not load: {error}
          </p>
        ) : !detail ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{profitRule(detail)}</p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat
                label="Revenue (before VAT)"
                value={kes(detail.revenue)}
                sub={revenueSplit(detail)?.join(", ")}
              />
              <Stat
                label="Costs"
                value={kes(detail.costs)}
                sub={detail.pending_costs > 0 ? `+ ${kes(detail.pending_costs)} pending (draft)` : undefined}
              />
              <Stat
                label="Profit"
                value={kes(detail.profit)}
                sub={`Margin ${marginText(detail.margin_pct)}`}
                className={tone(detail.profit)}
              />
              <Stat label="Received" value={kes(detail.received)} />
              <Stat label="Owed by client" value={kes(detail.receivable)} />
              <Stat label="Owed to vendors" value={kes(detail.payable)} />
              <Stat label="Cash position" value={kes(detail.cash_position)} className={tone(detail.cash_position)} />
            </div>

            <div>
              <h3 className="mb-2 font-medium">Quoted vs actual</h3>
              {linesError ? (
                <p className="text-sm text-red-600" role="alert">
                  Could not load: {linesError}
                </p>
              ) : lines === null ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                        <th className="p-2 font-normal">Section</th>
                        <th className="p-2 text-right font-normal">Quoted</th>
                        <th className="p-2 text-right font-normal">Actual (bills)</th>
                        <th className="p-2 text-right font-normal">Profit / Loss</th>
                        {showEng && (
                          <th className="p-2 text-right text-xs font-normal text-muted-foreground/70">Engineer&apos;s actual</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={showEng ? 5 : 4} className="p-3 text-muted-foreground">
                            No quotation sections for this project.
                          </td>
                        </tr>
                      ) : (
                        lines.map((l) => (
                          <tr key={l.line_key} className="border-b">
                            <td className="p-2">{l.description}</td>
                            <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(l.quoted)}</td>
                            <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(l.actual)}</td>
                            <td className={`whitespace-nowrap p-2 text-right font-medium tabular-nums ${tone(l.profit)}`}>
                              {kes(l.profit)}
                            </td>
                            {showEng && (
                              <td className="whitespace-nowrap p-2 text-right text-xs tabular-nums text-muted-foreground">
                                {l.engineer_actual === null ? "—" : kes(l.engineer_actual)}
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      {(() => {
                        const t = lineTotals(lines);
                        return (
                          <tr className="border-t-2 font-semibold">
                            <td className="p-2">Total</td>
                            <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(t.quoted)}</td>
                            <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(t.actual)}</td>
                            <td className={`whitespace-nowrap p-2 text-right tabular-nums ${tone(t.profit)}`}>{kes(t.profit)}</td>
                            {showEng && (
                              <td className="whitespace-nowrap p-2 text-right text-xs font-normal tabular-nums text-muted-foreground">
                                {t.engineer_actual === null ? "—" : kes(t.engineer_actual)}
                              </td>
                            )}
                          </tr>
                        );
                      })()}
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 font-medium">Invoices</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                      <th className="p-2 font-normal">Invoice</th>
                      <th className="p-2 font-normal">Date</th>
                      <th className="p-2 font-normal">Status</th>
                      <th className="p-2 text-right font-normal">Subtotal</th>
                      <th className="p-2 text-right font-normal">VAT</th>
                      <th className="p-2 text-right font-normal">Total</th>
                      <th className="p-2 text-right font-normal">Received</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.invoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-3 text-muted-foreground">
                          No invoices for this project.
                        </td>
                      </tr>
                    ) : (
                      detail.invoices.map((i) => (
                        <tr key={i.invoice_number} className="border-b">
                          <td className="whitespace-nowrap p-2">{i.invoice_number}</td>
                          <td className="whitespace-nowrap p-2">{i.issue_date}</td>
                          <td className="p-2 capitalize">{statusText(i.status)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(i.subtotal)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(i.vat)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(i.total)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(i.received)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 font-semibold">
                      <td colSpan={3} className="p-2">
                        Subtotal
                      </td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(inv, (i) => i.subtotal))}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(inv, (i) => i.vat))}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(inv, (i) => i.total))}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(inv, (i) => i.received))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-medium">Bills</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[860px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                      <th className="p-2 font-normal">Bill</th>
                      <th className="p-2 font-normal">Date</th>
                      <th className="p-2 font-normal">Vendor</th>
                      <th className="p-2 font-normal">Description</th>
                      <th className="p-2 font-normal">Account</th>
                      <th className="p-2 font-normal">Invoice</th>
                      <th className="p-2 font-normal">Status</th>
                      <th className="p-2 text-right font-normal">Amount</th>
                      <th className="p-2 text-right font-normal">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.bills.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-3 text-muted-foreground">
                          No bills for this project.
                        </td>
                      </tr>
                    ) : (
                      detail.bills.map((b, idx) => (
                        <tr key={`${b.bill_number ?? "bill"}-${idx}`} className="border-b">
                          <td className="whitespace-nowrap p-2">{b.bill_number ?? "—"}</td>
                          <td className="whitespace-nowrap p-2">{b.bill_date}</td>
                          <td className="p-2">{b.vendor ?? "—"}</td>
                          <td className="p-2">{b.description ?? ""}</td>
                          <td className="p-2">{b.expense_account ?? "—"}</td>
                          <td className="whitespace-nowrap p-2">{b.invoice_number ?? "—"}</td>
                          <td className="p-2 capitalize">{statusText(b.status)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(b.amount)}</td>
                          <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(b.paid)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 font-semibold">
                      <td colSpan={7} className="p-2">
                        Subtotal <span className="font-normal text-muted-foreground">(void bills excluded)</span>
                      </td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(bills, (b) => b.amount))}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(sum(bills, (b) => b.paid))}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-medium">Journal adjustments</h3>
              <JournalAdjustmentsTable adjustments={detail.adjustments} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ProjectPnlReport() {
  const today = useMemo(() => nairobiToday(), []);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<PnlSummaryRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<PnlFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const deferredText = useDeferredValue(text);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    loadPnlSummary(from, to)
      .then((r) => !cancelled && setRows(r))
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = errorMessage(e, "Could not load the project P&L.");
        setLoadError(msg);
        setRows([]);
        toast.error(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const shown = useMemo(() => filterSummary(rows ?? [], deferredText, filter), [rows, deferredText, filter]);
  const totals = useMemo(() => totalsOf(shown), [shown]);

  if (selected) return <DetailView projectId={selected} onBack={() => setSelected(null)} />;

  function exportCsv() {
    downloadCsvFile(
      `FusionPro-Project-PnL_${from || "start"}_to_${to || today}.csv`,
      summaryCsv(shown, periodLabel(from, to)),
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Project P&amp;L</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {periodLabel(from, to)} · revenue before VAT, less approved bills. Click a project for its detail.
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={shown.length === 0} onClick={exportCsv}>
            <Download className="mr-1 h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <ReportDateBar
          mode="range"
          today={today}
          from={from}
          to={to}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
          }}
        />
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_12rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search job no., project, location, status…"
              aria-label="Search projects"
              className="pl-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Show</Label>
            <Select value={filter} onValueChange={(v) => setFilter(v as PnlFilter)}>
              <SelectTrigger aria-label="Profit or loss filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="profit">Profit</SelectItem>
                <SelectItem value="loss">Loss</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {rows === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : loadError ? (
          <p className="text-sm text-red-600" role="alert">
            Could not load: {loadError}
          </p>
        ) : shown.length === 0 ? (
          <div className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
            No projects match these filters.
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {shown.length} project{shown.length === 1 ? "" : "s"}
            </p>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="p-2 font-normal">Job no.</th>
                    <th className="p-2 font-normal">Project</th>
                    <th className="p-2 font-normal">Status</th>
                    <th className="p-2 text-right font-normal">Revenue</th>
                    <th className="p-2 text-right font-normal">Costs</th>
                    <th className="p-2 text-right font-normal">Profit</th>
                    <th className="p-2 text-right font-normal">Margin %</th>
                    <th className="p-2 text-right font-normal">Received</th>
                    <th className="p-2 text-right font-normal">Paid out</th>
                    <th className="p-2 text-right font-normal">Cash position</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr
                      key={r.project_id}
                      className="cursor-pointer border-b transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                      tabIndex={0}
                      role="button"
                      title="Open project P&L"
                      onClick={() => setSelected(r.project_id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(r.project_id);
                        }
                      }}
                    >
                      <td className="whitespace-nowrap p-2">{r.job_number ?? "—"}</td>
                      <td className="p-2">
                        {r.title ?? "—"}
                        {r.location && <div className="text-xs text-muted-foreground">{r.location}</div>}
                      </td>
                      <td className="p-2 capitalize">{statusText(r.status)}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(r.revenue)}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">
                        {kes(r.costs)}
                        {r.pending_costs > 0 && (
                          <div className="text-xs text-muted-foreground">+ {kes(r.pending_costs)} pending</div>
                        )}
                      </td>
                      <td className={`whitespace-nowrap p-2 text-right font-medium tabular-nums ${tone(r.profit)}`}>
                        {kes(r.profit)}
                      </td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{marginText(r.margin_pct)}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(r.received)}</td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(r.paid_out)}</td>
                      <td className={`whitespace-nowrap p-2 text-right tabular-nums ${r.cash_position < 0 ? "text-red-700" : ""}`}>
                        {kes(r.cash_position)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td colSpan={3} className="p-2">
                      Total
                    </td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(totals.revenue)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">
                      {kes(totals.costs)}
                      {totals.pending_costs > 0 && (
                        <div className="text-xs font-normal text-muted-foreground">+ {kes(totals.pending_costs)} pending</div>
                      )}
                    </td>
                    <td className={`whitespace-nowrap p-2 text-right tabular-nums ${tone(totals.profit)}`}>{kes(totals.profit)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{marginText(totals.margin_pct)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(totals.received)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(totals.paid_out)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{kes(totals.cash_position)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Totals are for the rows shown. Profit = invoices before VAT minus approved bills; draft bills show as pending.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
