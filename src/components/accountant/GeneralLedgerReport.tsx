import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, FileText, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { downloadCsvFile } from "@/lib/csv";
import {
  GL_SOURCES,
  balanceLabel,
  buildLedger,
  ledgerFileName,
  ledgerToCsv,
  money,
  nairobiToday,
  periodLabel,
  presetRange,
  type GlAccount,
  type GlLine,
  type GlSource,
} from "@/lib/generalLedger";
import { loadGeneralLedgerData } from "@/lib/generalLedgerData";

export function GeneralLedgerReport() {
  const today = useMemo(() => nairobiToday(), []);
  const [accounts, setAccounts] = useState<GlAccount[]>([]);
  const [lines, setLines] = useState<GlLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [from, setFrom] = useState(() => presetRange("this-month", today).from);
  const [to, setTo] = useState(today);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [accountSearch, setAccountSearch] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState<GlSource>("all");
  const [showInactive, setShowInactive] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [xlsxBusy, setXlsxBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await loadGeneralLedgerData();
        if (cancelled) return;
        setAccounts(data.accounts);
        setLines(data.lines);
      } catch (e: unknown) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setLoadError(msg);
        toast.error(msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Typing stays responsive on large ledgers; the report catches up a moment later.
  const deferredText = useDeferredValue(text);
  const report = useMemo(
    () => buildLedger(accounts, lines, { from, to, accountIds, text: deferredText, source, showInactive }),
    [accounts, lines, from, to, accountIds, deferredText, source, showInactive],
  );

  const filterNotes = useMemo(() => {
    const notes: string[] = [];
    if (accountIds.length > 0) {
      const names = accounts
        .filter((a) => accountIds.includes(a.id))
        .map((a) => a.code)
        .join(", ");
      notes.push(`Accounts: ${names}`);
    }
    if (text.trim()) notes.push(`Search: "${text.trim()}"`);
    if (source !== "all") notes.push(`Source: ${GL_SOURCES.find((s) => s.key === source)?.label}`);
    if (showInactive) notes.push("Including accounts with no activity");
    return notes;
  }, [accountIds, accounts, text, source, showInactive]);

  function applyPreset(p: "this-month" | "last-month" | "this-year" | "all") {
    const r = presetRange(p, today);
    setFrom(r.from);
    setTo(r.to);
  }

  function exportCsv() {
    downloadCsvFile(ledgerFileName("csv", from, to, today), ledgerToCsv(report, from));
  }

  async function exportExcel() {
    if (xlsxBusy) return;
    setXlsxBusy(true);
    try {
      // Let the button repaint before the heavy work starts.
      await new Promise((r) => setTimeout(r, 30));
      // exceljs is loaded here, on demand, so it stays out of the main bundle.
      const { buildGeneralLedgerXlsx } = await import("@/lib/generalLedgerXlsx");
      const blob = await buildGeneralLedgerXlsx({
        report,
        from,
        to,
        filters: filterNotes,
        generated: today,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = ledgerFileName("xlsx", from, to, today);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not build the Excel file.");
    } finally {
      setXlsxBusy(false);
    }
  }

  async function exportPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      // Let the button repaint before the heavy work starts.
      await new Promise((r) => setTimeout(r, 30));
      const { buildGeneralLedgerPdf } = await import("@/lib/generalLedgerPdf");
      const { blob } = await buildGeneralLedgerPdf({
        report,
        from,
        to,
        filters: filterNotes,
        generated: today,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = ledgerFileName("pdf", from, to, today);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not build the PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  const visibleAccountPicks = accounts.filter((a) =>
    `${a.code} ${a.name}`.toLowerCase().includes(accountSearch.trim().toLowerCase()),
  );
  const accountButtonLabel =
    accountIds.length === 0
      ? "All accounts"
      : accountIds.length === 1
        ? (() => {
            const a = accounts.find((x) => x.id === accountIds[0]);
            return a ? `${a.code} — ${a.name}` : "1 account";
          })()
        : `${accountIds.length} accounts`;

  const diff = report.ledgerCheck.debit - report.ledgerCheck.credit;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>General Ledger</CardTitle>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={loading || report.blocks.length === 0}
              onClick={exportCsv}
            >
              <Download className="mr-1 h-4 w-4" />
              Export CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading || xlsxBusy || report.blocks.length === 0}
              onClick={() => void exportExcel()}
            >
              <FileSpreadsheet className="mr-1 h-4 w-4" />
              {xlsxBusy ? "Building Excel…" : "Export Excel"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading || pdfBusy}
              onClick={() => void exportPdf()}
            >
              <FileText className="mr-1 h-4 w-4" />
              {pdfBusy ? "Building PDF…" : "Export PDF"}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* filters: stack on phones */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="gl-from">From</Label>
            <Input id="gl-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gl-to">To</Label>
            <Input id="gl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Account</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className="w-full justify-start overflow-hidden font-normal">
                  <span className="truncate">{accountButtonLabel}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[min(22rem,90vw)] p-2" align="start">
                <Input
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Find account…"
                  className="mb-2"
                />
                <div className="mb-2 flex justify-between text-xs">
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => setAccountIds(accounts.map((a) => a.id))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => setAccountIds([])}
                  >
                    Clear (all accounts)
                  </button>
                </div>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {visibleAccountPicks.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-accent"
                    >
                      <Checkbox
                        checked={accountIds.includes(a.id)}
                        onCheckedChange={(v) =>
                          setAccountIds((prev) =>
                            v === true ? [...prev, a.id] : prev.filter((id) => id !== a.id),
                          )
                        }
                      />
                      <span className="min-w-0 break-words">
                        {a.code} — {a.name}
                      </span>
                    </label>
                  ))}
                  {visibleAccountPicks.length === 0 && (
                    <p className="px-1 py-2 text-sm text-muted-foreground">No accounts match.</p>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          <div className="space-y-1.5">
            <Label>Source</Label>
            <Select value={source} onValueChange={(v) => setSource(v as GlSource)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GL_SOURCES.map((s) => (
                  <SelectItem key={s.key} value={s.key}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => applyPreset("this-month")}>
            This month
          </Button>
          <Button variant="outline" size="sm" onClick={() => applyPreset("last-month")}>
            Last month
          </Button>
          <Button variant="outline" size="sm" onClick={() => applyPreset("this-year")}>
            This year
          </Button>
          <Button variant="outline" size="sm" onClick={() => applyPreset("all")}>
            All time
          </Button>
        </div>

        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search description or reference…"
              aria-label="Search description or reference"
              className="pl-9"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={showInactive} onCheckedChange={setShowInactive} />
            Show accounts with no activity
          </label>
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading the ledger…</p>
        ) : loadError ? (
          <p className="text-sm text-red-600">Could not load the ledger: {loadError}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span aria-live="polite">
                {periodLabel(from, to)} · {report.rowCount} line{report.rowCount === 1 ? "" : "s"} in{" "}
                {report.blocks.length} account{report.blocks.length === 1 ? "" : "s"}
              </span>
              {report.rowsFiltered && <span>Rows filtered. Balances include all entries.</span>}
            </div>

            {report.blocks.length === 0 ? (
              <div className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
                No ledger activity matches these filters.
              </div>
            ) : (
              <div className="space-y-5">
                {report.blocks.map((b) => (
                  <div key={b.account.id} className="overflow-x-auto rounded-lg border">
                    <table className="w-full min-w-[640px] text-sm">
                      <caption className="bg-muted/50 px-3 py-2 text-left font-semibold">
                        {b.account.code} — {b.account.name}
                      </caption>
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="whitespace-nowrap p-2 font-normal">Date</th>
                          <th className="p-2 font-normal">Reference</th>
                          <th className="p-2 font-normal">Description</th>
                          <th className="p-2 text-right font-normal">Debit</th>
                          <th className="p-2 text-right font-normal">Credit</th>
                          <th className="whitespace-nowrap p-2 text-right font-normal">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b italic text-muted-foreground">
                          <td className="p-2" colSpan={5}>
                            Opening balance
                          </td>
                          <td className="whitespace-nowrap p-2 text-right">
                            {balanceLabel(b.opening)}
                          </td>
                        </tr>
                        {b.rows.map((r) => (
                          <tr key={r.line.id} className="border-b border-border/50 align-top">
                            <td className="whitespace-nowrap p-2">{r.line.entry_date}</td>
                            <td className="p-2 text-muted-foreground">{r.line.reference ?? ""}</td>
                            <td className="p-2">{r.line.description}</td>
                            <td className="whitespace-nowrap p-2 text-right">
                              {money(r.debit, true)}
                            </td>
                            <td className="whitespace-nowrap p-2 text-right">
                              {money(r.credit, true)}
                            </td>
                            <td className="whitespace-nowrap p-2 text-right">
                              {balanceLabel(r.balance)}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t-2 font-semibold">
                          <td className="p-2" colSpan={3}>
                            Closing balance
                          </td>
                          <td className="whitespace-nowrap p-2 text-right">
                            {money(b.periodDebit, true)}
                          </td>
                          <td className="whitespace-nowrap p-2 text-right">
                            {money(b.periodCredit, true)}
                          </td>
                          <td className="whitespace-nowrap p-2 text-right">
                            {balanceLabel(b.closing)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}

                <div className="overflow-x-auto rounded-lg border">
                  <div className="flex min-w-[640px] items-center justify-between gap-4 p-3 font-semibold">
                    <span>Grand total for the period</span>
                    <span className="flex gap-8">
                      <span>Debit {money(report.totals.debit)}</span>
                      <span>Credit {money(report.totals.credit)}</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {diff === 0 ? (
              <p className="text-sm text-emerald-700">
                ✓ Check: total debits equal total credits ({money(report.ledgerCheck.debit)}).
              </p>
            ) : (
              <p
                role="alert"
                className="rounded-md border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-700"
              >
                Warning: debits and credits differ by {money(Math.abs(diff))}. The ledger is out of
                balance.
              </p>
            )}
            {(report.rowsFiltered || accountIds.length > 0) && (
              <p className="text-xs text-muted-foreground">
                The check covers every account and entry in the period, whatever filters are applied.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
