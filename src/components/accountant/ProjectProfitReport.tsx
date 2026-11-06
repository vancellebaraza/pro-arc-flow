import { Fragment, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, Search } from "lucide-react";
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
import { downloadCsvFile } from "@/lib/csv";
import { csvNum, csvText, money, nairobiToday, periodLabel } from "@/lib/generalLedger";
import {
  PP_SORTS,
  buildProjectProfit,
  type PpBill,
  type PpInvoice,
  type PpProject,
  type PpSort,
} from "@/lib/projectProfit";
import { loadProjectProfitData } from "@/lib/projectProfitData";

const pct = (m: number | null) => (m === null ? "" : `${m.toFixed(1)}%`);
const profitClass = (cents: number) => (cents < 0 ? "text-red-700" : "");

export function ProjectProfitReport() {
  const today = useMemo(() => nairobiToday(), []);
  const [data, setData] = useState<{
    projects: PpProject[];
    invoices: PpInvoice[];
    bills: PpBill[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [sort, setSort] = useState<PpSort>("profit");
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const d = await loadProjectProfitData();
        if (!cancelled) setData(d);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!cancelled) {
          setLoadError(msg);
          toast.error(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const deferredText = useDeferredValue(text);
  const report = useMemo(
    () =>
      data
        ? buildProjectProfit(data.projects, data.invoices, data.bills, { from, to }, deferredText, sort)
        : null,
    [data, from, to, deferredText, sort],
  );

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exportCsv() {
    if (!report) return;
    const head = [
      "Job number",
      "Project title",
      "Site location",
      "Client",
      "Revenue",
      "Direct costs",
      "Gross profit",
      "Margin %",
    ];
    const out = [head.map((h) => csvText(h)).join(",")];
    for (const r of report.rows) {
      out.push(
        [
          csvText(r.project.job_number),
          csvText(r.project.title),
          csvText(r.project.location),
          csvText(r.project.client_name),
          csvNum(r.revenue),
          csvNum(r.costs),
          csvNum(r.profit),
          r.margin === null ? "" : r.margin.toFixed(1),
        ].join(","),
      );
    }
    out.push(
      [
        csvText(""),
        csvText("Total"),
        csvText(""),
        csvText(""),
        csvNum(report.totals.revenue),
        csvNum(report.totals.costs),
        csvNum(report.totals.profit),
        report.totals.margin === null ? "" : report.totals.margin.toFixed(1),
      ].join(","),
    );
    downloadCsvFile(
      `FusionPro-Project-Profit_${from || "start"}_to_${to || today}.csv`,
      out.join("\r\n") + "\r\n",
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Project Profit</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {periodLabel(from, to)} · revenue before VAT, less direct costs (5000-series bills)
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={!report || report.rows.length === 0}
            onClick={exportCsv}
          >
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
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_16rem]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search job no., title, location, client…"
              aria-label="Search projects"
              className="pl-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Sort by</Label>
            <Select value={sort} onValueChange={(v) => setSort(v as PpSort)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PP_SORTS.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : loadError || !report ? (
          <p className="text-sm text-red-600">Could not load: {loadError}</p>
        ) : report.rows.length === 0 ? (
          <div className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
            No projects with invoices or cost bills match these filters.
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {report.rows.length} project{report.rows.length === 1 ? "" : "s"}
            </p>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="w-8 p-2" />
                    <th className="p-2 font-normal">Job number</th>
                    <th className="p-2 font-normal">Project title</th>
                    <th className="p-2 font-normal">Site location</th>
                    <th className="p-2 font-normal">Client</th>
                    <th className="p-2 text-right font-normal">Revenue</th>
                    <th className="p-2 text-right font-normal">Direct costs</th>
                    <th className="p-2 text-right font-normal">Gross profit</th>
                    <th className="p-2 text-right font-normal">Margin %</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => {
                    const isOpen = open.has(r.project.id);
                    return (
                      <Fragment key={r.project.id}>
                        <tr
                          className="cursor-pointer border-b hover:bg-muted/50"
                          tabIndex={0}
                          role="button"
                          aria-expanded={isOpen}
                          onClick={() => toggle(r.project.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggle(r.project.id);
                            }
                          }}
                        >
                          <td className="p-2">
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            )}
                          </td>
                          <td className="whitespace-nowrap p-2">{r.project.job_number ?? "—"}</td>
                          <td className="p-2">{r.project.title ?? "—"}</td>
                          <td className="p-2">{r.project.location ?? "—"}</td>
                          <td className="p-2">{r.project.client_name ?? "—"}</td>
                          <td className="whitespace-nowrap p-2 text-right">{money(r.revenue)}</td>
                          <td className="whitespace-nowrap p-2 text-right">{money(r.costs)}</td>
                          <td
                            className={`whitespace-nowrap p-2 text-right font-medium ${profitClass(r.profit)}`}
                          >
                            {money(r.profit)}
                          </td>
                          <td className={`whitespace-nowrap p-2 text-right ${profitClass(r.profit)}`}>
                            {pct(r.margin)}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b bg-muted/20">
                            <td colSpan={9} className="space-y-3 p-3 pl-10">
                              <div>
                                <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                                  Direct costs by account
                                </div>
                                {r.costByAccount.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">No direct costs.</p>
                                ) : (
                                  r.costByAccount.map((c) => (
                                    <div key={c.code} className="flex justify-between gap-4 py-0.5">
                                      <span>
                                        {c.code} {c.name}
                                      </span>
                                      <span>{money(c.amount)}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div>
                                <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                                  Invoices (before VAT)
                                </div>
                                {r.invoices.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">No invoices.</p>
                                ) : (
                                  r.invoices.map((i) => (
                                    <div key={i.id} className="flex justify-between gap-4 py-0.5">
                                      <span>
                                        {i.invoice_number} · {i.issue_date}
                                      </span>
                                      <span>{money(i.revenue)}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div>
                                <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                                  Cost bills
                                </div>
                                {r.bills.length === 0 ? (
                                  <p className="text-sm text-muted-foreground">No cost bills.</p>
                                ) : (
                                  r.bills.map((b) => (
                                    <div key={b.id} className="flex justify-between gap-4 py-0.5">
                                      <span className="min-w-0 break-words">
                                        {b.bill_number || b.description || "Bill"} · {b.bill_date} ·{" "}
                                        {b.account_code}
                                      </span>
                                      <span className="shrink-0">{money(b.amount)}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 font-semibold">
                    <td colSpan={5} className="p-2">
                      Total
                    </td>
                    <td className="whitespace-nowrap p-2 text-right">{money(report.totals.revenue)}</td>
                    <td className="whitespace-nowrap p-2 text-right">{money(report.totals.costs)}</td>
                    <td
                      className={`whitespace-nowrap p-2 text-right ${profitClass(report.totals.profit)}`}
                    >
                      {money(report.totals.profit)}
                    </td>
                    <td
                      className={`whitespace-nowrap p-2 text-right ${profitClass(report.totals.profit)}`}
                    >
                      {pct(report.totals.margin)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        {report && (
          <div className="space-y-1 text-sm">
            <div className="flex flex-wrap justify-between gap-2 rounded-md border p-3">
              <span>Direct costs not assigned to a project</span>
              <span className="font-medium">
                {money(report.unassigned.amount)}
                {report.unassigned.count > 0
                  ? ` (${report.unassigned.count} bill${report.unassigned.count === 1 ? "" : "s"})`
                  : ""}
              </span>
            </div>
            {report.unlinkedRevenue !== 0 && (
              <p className="text-muted-foreground">
                Invoices not linked to any project (not in the table): {money(report.unlinkedRevenue)}{" "}
                before VAT.
              </p>
            )}
            <p className="text-muted-foreground">
              Cost of sales posted by manual journal is not included in this view. Search applies to
              the table only; the totals are for the rows shown.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
