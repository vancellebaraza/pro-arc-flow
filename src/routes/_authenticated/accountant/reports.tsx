import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CsvButton } from "@/components/accountant/CsvButton";
import { GeneralLedgerReport } from "@/components/accountant/GeneralLedgerReport";
import { loadAging as loadAgingData, loadLedgerLines, type AgingRow } from "@/lib/accounting";
import { ReportDateBar } from "@/components/accountant/ReportDateBar";
import { ProjectProfitReport } from "@/components/accountant/ProjectProfitReport";
import { PlDetailControls, PlSection } from "@/components/accountant/ProfitLossDetail";
import { balanceLabel, formatDay, money, nairobiToday, periodLabel } from "@/lib/generalLedger";
import { buildTrialBalance } from "@/lib/trialBalance";
import { groupItemsByAccount, type PlItem } from "@/lib/plDetail";
import { loadPlItems } from "@/lib/plDetailData";
import {
  balancesFor,
  statementsOf,
  type AccountBalance,
  type LedgerAccountInfo,
  type LedgerLine,
} from "@/lib/reportSums";

const REPORT_TABS = ["trial-balance", "pl", "balance-sheet", "aging", "general-ledger", "project-profit"] as const;
type ReportTab = (typeof REPORT_TABS)[number];

export const Route = createFileRoute("/_authenticated/accountant/reports")({
  validateSearch: (search: Record<string, unknown>): { tab?: ReportTab } => ({
    tab: REPORT_TABS.find((t) => t === search.tab),
  }),
  component: ReportsPage,
});

interface PartyView {
  kind: "client" | "vendor";
  id: string;
  name: string;
}

interface PartyDoc {
  id: string;
  number: string;
  status: string;
  date: string;
  due: string | null;
  total: number;
  paid: number;
}

interface PartyPayment {
  id: string;
  date: string;
  amount: number;
  method: string | null;
  reference: string | null;
}

function PartyDialog({ party, onClose }: { party: PartyView | null; onClose: () => void }) {
  const [docs, setDocs] = useState<PartyDoc[]>([]);
  const [payments, setPayments] = useState<PartyPayment[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!party) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        if (party.kind === "client") {
          const [{ data: invs, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
            supabase
              .from("invoices")
              .select("id,invoice_number,status,total,issue_date,due_date")
              .eq("client_id", party.id)
              .neq("status", "void")
              .order("issue_date", { ascending: false }),
            supabase
              .from("payments")
              .select("id,amount,method,received_date,reference")
              .eq("client_id", party.id)
              .is("voided_at", null)
              .order("received_date", { ascending: false }),
          ]);
          if (e1 || e2) throw e1 ?? e2;
          const ids = (invs ?? []).map((i) => i.id);
          const { data: allocs } = ids.length
            ? await supabase
                .from("payment_allocations")
                .select("invoice_id,amount_applied,payments!inner(voided_at)")
                .is("payments.voided_at", null)
                .in("invoice_id", ids)
            : { data: [] };
          const paid = new Map<string, number>();
          for (const a of allocs ?? [])
            paid.set(a.invoice_id, (paid.get(a.invoice_id) ?? 0) + (Number(a.amount_applied) || 0));
          if (cancelled) return;
          setDocs(
            (invs ?? []).map((i) => ({
              id: i.id,
              number: i.invoice_number,
              status: i.status,
              date: i.issue_date,
              due: i.due_date,
              total: Number(i.total) || 0,
              paid: paid.get(i.id) ?? 0,
            })),
          );
          setPayments(
            (pays ?? []).map((x) => ({
              id: x.id,
              date: x.received_date,
              amount: Number(x.amount) || 0,
              method: x.method,
              reference: x.reference,
            })),
          );
        } else {
          const [{ data: bills, error: e1 }, { data: pays, error: e2 }] = await Promise.all([
            supabase
              .from("bills")
              .select("id,bill_number,description,status,amount,bill_date,due_date")
              .eq("vendor_id", party.id)
              .order("bill_date", { ascending: false }),
            supabase
              .from("vendor_payments")
              .select("id,amount,method,paid_date,reference")
              .eq("vendor_id", party.id)
              .order("paid_date", { ascending: false }),
          ]);
          if (e1 || e2) throw e1 ?? e2;
          const ids = (bills ?? []).map((b) => b.id);
          const { data: allocs } = ids.length
            ? await supabase
                .from("vendor_payment_allocations")
                .select("bill_id,amount_applied")
                .in("bill_id", ids)
            : { data: [] };
          const paid = new Map<string, number>();
          for (const a of allocs ?? [])
            paid.set(a.bill_id, (paid.get(a.bill_id) ?? 0) + (Number(a.amount_applied) || 0));
          if (cancelled) return;
          setDocs(
            (bills ?? []).map((b) => ({
              id: b.id,
              number: b.bill_number || b.description,
              status: b.status,
              date: b.bill_date,
              due: b.due_date,
              total: Number(b.amount) || 0,
              paid: paid.get(b.id) ?? 0,
            })),
          );
          setPayments(
            (pays ?? []).map((x) => ({
              id: x.id,
              date: x.paid_date,
              amount: Number(x.amount) || 0,
              method: x.method,
              reference: x.reference,
            })),
          );
        }
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      setDocs([]);
      setPayments([]);
    };
  }, [party]);

  const docLabel = party?.kind === "client" ? "Invoices" : "Bills";
  const docHeaders = [
    party?.kind === "client" ? "Invoice" : "Bill",
    "Status",
    "Date",
    "Due",
    "Total",
    "Paid",
    "Balance",
  ];
  const docRows = docs.map((d) => [
    d.number,
    d.status,
    d.date,
    d.due,
    d.total,
    d.paid,
    round2(d.total - d.paid),
  ]);

  return (
    <Dialog open={party !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{party?.name}</DialogTitle>
          <DialogDescription>
            {party?.kind === "client" ? "Client" : "Vendor"} account: {docLabel.toLowerCase()} and
            payments.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="space-y-6">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-medium">{docLabel}</h3>
                <CsvButton
                  name={`${(party?.name ?? "party").replace(/\s+/g, "-").toLowerCase()}-${docLabel.toLowerCase()}`}
                  headers={docHeaders}
                  rows={docRows}
                />
              </div>
              {docs.length === 0 ? (
                <p className="text-sm text-muted-foreground">None.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2">{docHeaders[0]}</th>
                      <th className="py-2">Status</th>
                      <th className="py-2">Due</th>
                      <th className="py-2 text-right">Total</th>
                      <th className="py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr key={d.id} className="border-b">
                        <td className="py-2">{d.number}</td>
                        <td className="py-2 capitalize">{d.status.replace("_", " ")}</td>
                        <td className="py-2">{d.due ?? "—"}</td>
                        <td className="py-2 text-right">{d.total.toFixed(2)}</td>
                        <td className="py-2 text-right">{round2(d.total - d.paid).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-medium">Payments</h3>
                <CsvButton
                  name={`${(party?.name ?? "party").replace(/\s+/g, "-").toLowerCase()}-payments`}
                  headers={["Date", "Amount", "Method", "Reference"]}
                  rows={payments.map((x) => [x.date, x.amount, x.method, x.reference])}
                />
              </div>
              {payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">None.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2">Date</th>
                      <th className="py-2">Method</th>
                      <th className="py-2">Reference</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((x) => (
                      <tr key={x.id} className="border-b">
                        <td className="py-2">{x.date}</td>
                        <td className="py-2">{x.method ?? "—"}</td>
                        <td className="py-2">{x.reference ?? "—"}</td>
                        <td className="py-2 text-right">{x.amount.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function ReportsPage() {
  const navigate = useNavigate();
  const { tab = "trial-balance" } = Route.useSearch();
  const [today] = useState(() => nairobiToday());
  const [ledgerAccounts, setLedgerAccounts] = useState<LedgerAccountInfo[]>([]);
  const [ledgerLines, setLedgerLines] = useState<LedgerLine[]>([]);
  // Balance Sheet is an "as at" report. Trial Balance and Profit & Loss cover a range. The Trial
  // Balance defaults to everything up to today, so today's figures are unchanged.
  const [tbFrom, setTbFrom] = useState("");
  const [tbTo, setTbTo] = useState(today);
  const [bsAsAt, setBsAsAt] = useState(today);
  const [plFrom, setPlFrom] = useState("");
  const [plTo, setPlTo] = useState("");
  const [showZero, setShowZero] = useState(true);
  // Profit & Loss entry details: loaded once, the first time the tab is opened.
  const [plItems, setPlItems] = useState<PlItem[] | null>(null);
  const [plItemsLoading, setPlItemsLoading] = useState(false);
  const [plItemsFailed, setPlItemsFailed] = useState(false);
  const [plShowDetails, setPlShowDetails] = useState(true);
  const [plCollapsed, setPlCollapsed] = useState<Set<string>>(new Set());
  const [arAging, setArAging] = useState<AgingRow[]>([]);
  const [apAging, setApAging] = useState<AgingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [agingLoading, setAgingLoading] = useState(true);
  const [party, setParty] = useState<PartyView | null>(null);

  useEffect(() => {
    void loadBalances();
    void loadAging();
  }, []);

  async function loadAging() {
    setAgingLoading(true);
    try {
      const { ar, ap } = await loadAgingData();
      setArAging(ar);
      setApAging(ap);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setAgingLoading(false);
    }
  }

  async function loadBalances() {
    setLoading(true);

    try {
      // Paged read: a plain select would silently stop at 1000 journal lines.
      const ledger = await loadLedgerLines();
      setLedgerAccounts(ledger.accounts);
      setLedgerLines(ledger.lines);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }

  // Trial Balance for a period, in integer cents. Opening = every line dated before From (nothing
  // when From is empty); period = lines from From to To inclusive; closing = opening + period.
  // Balances carry forward as they are: revenue and expenses are not netted into retained earnings.
  const tb = useMemo(
    () => buildTrialBalance(ledgerAccounts, ledgerLines, { from: tbFrom, to: tbTo, showZero }),
    [ledgerAccounts, ledgerLines, tbFrom, tbTo, showZero],
  );

  // P&L: revenue and expense lines inside the chosen range (All time by default). Expense accounts
  // split by code: 5000-5999 is cost of sales, everything else is operating expenses.
  const pl = useMemo(
    () => statementsOf(balancesFor(ledgerAccounts, ledgerLines, { from: plFrom, to: plTo })),
    [ledgerAccounts, ledgerLines, plFrom, plTo],
  );
  const {
    revenueRows,
    costOfSalesRows,
    operatingExpenseRows,
    totalRevenue,
    totalCostOfSales,
    totalExpenses,
    grossProfit,
    netProfit,
  } = pl;

  const plAccountsKey = useMemo(
    () =>
      ledgerAccounts
        .filter((a) => a.type === "expense")
        .map((a) => a.id)
        .join(","),
    [ledgerAccounts],
  );
  useEffect(() => {
    if (tab !== "pl" || plItems !== null || plItemsLoading || plItemsFailed || !plAccountsKey) return;
    let cancelled = false;
    setPlItemsLoading(true);
    loadPlItems(plAccountsKey.split(","))
      .then((items) => {
        if (!cancelled) setPlItems(items);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPlItemsFailed(true);
        toast.error(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setPlItemsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, plAccountsKey]);
  const plItemsByAccount = useMemo(
    () => groupItemsByAccount(plItems ?? [], { from: plFrom, to: plTo }),
    [plItems, plFrom, plTo],
  );
  const plToggle = (id: string) =>
    setPlCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Balance Sheet as at a date. Retained earnings is the cumulative net profit up to that date
  // that has not been closed to equity, so assets = liabilities + equity holds on any date.
  const bs = useMemo(
    () => statementsOf(balancesFor(ledgerAccounts, ledgerLines, { to: bsAsAt })),
    [ledgerAccounts, ledgerLines, bsAsAt],
  );
  const { assetRows, liabilityRows, equityRows, totalAssets, totalLiabilities, totalEquity } = bs;

  return (
    <div className="fade-in flex flex-col gap-5">
      <div>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight">Reports</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Computed live from the general ledger — never stored, always current.
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) =>
            void navigate({
              to: "/accountant/reports",
              search: { tab: v as ReportTab },
              replace: true,
            })
          }
        >
          <TabsList>
            <TabsTrigger value="trial-balance">Trial Balance</TabsTrigger>
            <TabsTrigger value="pl">Profit &amp; Loss</TabsTrigger>
            <TabsTrigger value="balance-sheet">Balance Sheet</TabsTrigger>
            <TabsTrigger value="aging">AR/AP Aging</TabsTrigger>
            <TabsTrigger value="general-ledger">General Ledger</TabsTrigger>
            <TabsTrigger value="project-profit">Project Profit</TabsTrigger>
          </TabsList>

          <TabsContent value="trial-balance">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Trial Balance</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground" data-testid="tb-range">
                      {tbFrom
                        ? `From ${formatDay(tbFrom)} ${tbTo ? `to ${formatDay(tbTo)}` : "onwards"}`
                        : tbTo
                          ? `All time, as at ${formatDay(tbTo)}`
                          : "All time"}
                    </p>
                  </div>
                  <CsvButton
                    name={`trial-balance-${tbFrom || "start"}-to-${tbTo || "latest"}`}
                    headers={[
                      "Code",
                      "Account",
                      "Type",
                      "Opening balance",
                      "Period debits",
                      "Period credits",
                      "Closing balance Dr",
                      "Closing balance Cr",
                    ]}
                    rows={[
                      ...tb.rows.map((r) => [
                        r.code,
                        r.name,
                        r.type,
                        r.openingNet === 0
                          ? "0.00"
                          : `${(Math.abs(r.openingNet) / 100).toFixed(2)} ${r.openingNet > 0 ? "Dr" : "Cr"}`,
                        (r.periodDebit / 100).toFixed(2),
                        (r.periodCredit / 100).toFixed(2),
                        r.closingNet < 0 ? "" : (r.closingDr / 100).toFixed(2),
                        r.closingNet < 0 ? (r.closingCr / 100).toFixed(2) : "",
                      ]),
                      [
                        "",
                        "Total",
                        "",
                        `${(tb.totals.openingDr / 100).toFixed(2)} Dr / ${(tb.totals.openingCr / 100).toFixed(2)} Cr`,
                        (tb.totals.periodDebit / 100).toFixed(2),
                        (tb.totals.periodCredit / 100).toFixed(2),
                        (tb.totals.closingDr / 100).toFixed(2),
                        (tb.totals.closingCr / 100).toFixed(2),
                      ],
                      ["", `From ${tbFrom || "start"}`, "", "", "", "", "", ""],
                      ["", `To ${tbTo || "latest"}`, "", "", "", "", "", ""],
                    ]}
                  />
                </div>
              </CardHeader>
              <CardContent>
                <ReportDateBar
                  mode="range"
                  today={today}
                  from={tbFrom}
                  to={tbTo}
                  onChange={(f, t) => {
                    setTbFrom(f);
                    setTbTo(t);
                  }}
                />
                <div className="mb-3 flex items-center gap-2">
                  <Switch id="tb-show-zero" checked={showZero} onCheckedChange={setShowZero} />
                  <Label htmlFor="tb-show-zero" className="text-sm">
                    Show zero-balance accounts
                  </Label>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-2">Code</th>
                        <th className="py-2">Account</th>
                        <th className="py-2">Type</th>
                        <th className="py-2 text-right">Opening balance</th>
                        <th className="py-2 text-right">Period debits</th>
                        <th className="py-2 text-right">Period credits</th>
                        <th className="py-2 text-right">Closing Dr</th>
                        <th className="py-2 text-right">Closing Cr</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tb.rows.map((row) => (
                        <tr
                          key={row.id}
                          className="cursor-pointer border-b hover:bg-muted/50"
                          tabIndex={0}
                          role="link"
                          title="Open account ledger"
                          onClick={() =>
                            void navigate({
                              to: "/accountant/account-ledger",
                              search: { account: row.id },
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter")
                              void navigate({
                                to: "/accountant/account-ledger",
                                search: { account: row.id },
                              });
                          }}
                        >
                          <td className="py-2">{row.code}</td>
                          <td className="py-2">{row.name}</td>
                          <td className="py-2 capitalize">{row.type}</td>
                          <td className="py-2 text-right">{balanceLabel(row.openingNet)}</td>
                          <td className="py-2 text-right">{money(row.periodDebit)}</td>
                          <td className="py-2 text-right">{money(row.periodCredit)}</td>
                          <td className="py-2 text-right">
                            {row.closingNet < 0 ? "" : money(row.closingDr)}
                          </td>
                          <td className="py-2 text-right">
                            {row.closingNet < 0 ? money(row.closingCr) : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold">
                        <td colSpan={3} className="py-2">
                          Total
                        </td>
                        <td className="py-2 text-right">
                          {money(tb.totals.openingDr)} Dr / {money(tb.totals.openingCr)} Cr
                        </td>
                        <td className="py-2 text-right">{money(tb.totals.periodDebit)}</td>
                        <td className="py-2 text-right">{money(tb.totals.periodCredit)}</td>
                        <td className="py-2 text-right">{money(tb.totals.closingDr)}</td>
                        <td className="py-2 text-right">{money(tb.totals.closingCr)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <div className="mt-3 space-y-1 text-sm font-medium" data-testid="tb-check">
                  {tb.checks.ok ? (
                    <p className="text-green-700">
                      Balanced: opening, period and closing all agree.
                    </p>
                  ) : (
                    <>
                      {tb.checks.opening !== 0 && (
                        <p className="text-red-700" role="alert">
                          Opening balances are out by {money(Math.abs(tb.checks.opening))} (
                          {tb.checks.opening > 0 ? "debits exceed credits" : "credits exceed debits"}
                          ).
                        </p>
                      )}
                      {tb.checks.period !== 0 && (
                        <p className="text-red-700" role="alert">
                          Period debits and credits are out by {money(Math.abs(tb.checks.period))} (
                          {tb.checks.period > 0 ? "debits exceed credits" : "credits exceed debits"}
                          ).
                        </p>
                      )}
                      {tb.checks.closing !== 0 && (
                        <p className="text-red-700" role="alert">
                          Closing balances are out by {money(Math.abs(tb.checks.closing))} (
                          {tb.checks.closing > 0 ? "debits exceed credits" : "credits exceed debits"}
                          ).
                        </p>
                      )}
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="general-ledger">
            {tab === "general-ledger" && <GeneralLedgerReport />}
          </TabsContent>

          <TabsContent value="project-profit">
            {tab === "project-profit" && <ProjectProfitReport />}
          </TabsContent>

          <TabsContent value="pl">
            <Card>
              <CardHeader>
                <CardTitle>Profit &amp; Loss</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">{periodLabel(plFrom, plTo)}</p>
              </CardHeader>
              <CardContent className="space-y-6">
                <ReportDateBar
                  mode="range"
                  today={today}
                  from={plFrom}
                  to={plTo}
                  onChange={(f, t) => {
                    setPlFrom(f);
                    setPlTo(t);
                  }}
                />
                <div>
                  <h3 className="mb-2 font-medium">Revenue</h3>
                  {revenueRows.map((r) => (
                    <div key={r.code} className="flex justify-between py-1 text-sm">
                      <span>{r.name}</span>
                      <span>{r.balance.toFixed(2)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t py-1 text-sm font-medium">
                    <span>Total Revenue</span>
                    <span>{totalRevenue.toFixed(2)}</span>
                  </div>
                </div>
                <PlDetailControls
                  showDetails={plShowDetails}
                  onShowDetails={setPlShowDetails}
                  onExpandAll={() => setPlCollapsed(new Set())}
                  onCollapseAll={() =>
                    setPlCollapsed(
                      new Set([...costOfSalesRows, ...operatingExpenseRows].map((r) => r.id)),
                    )
                  }
                  loading={plItemsLoading}
                />
                {plItemsFailed && (
                  <p className="text-sm font-medium text-red-700" role="alert">
                    The entries behind the accounts could not be loaded. The totals below are
                    unaffected.
                  </p>
                )}
                <PlSection
                  title="Cost of sales"
                  totalLabel="Total Cost of Sales"
                  rows={costOfSalesRows}
                  total={totalCostOfSales}
                  itemsByAccount={plItemsByAccount}
                  itemsReady={plItems !== null}
                  showDetails={plShowDetails}
                  collapsed={plCollapsed}
                  onToggle={plToggle}
                />
                <div className="flex justify-between border-t-2 pt-2 text-base font-semibold">
                  <span>Gross Profit</span>
                  <span className={grossProfit >= 0 ? "text-green-700" : "text-red-700"}>
                    {grossProfit.toFixed(2)}
                  </span>
                </div>
                <PlSection
                  title="Expenses"
                  totalLabel="Total Expenses"
                  rows={operatingExpenseRows}
                  total={totalExpenses}
                  itemsByAccount={plItemsByAccount}
                  itemsReady={plItems !== null}
                  showDetails={plShowDetails}
                  collapsed={plCollapsed}
                  onToggle={plToggle}
                />
                <div className="flex justify-between border-t-2 pt-2 text-base font-semibold">
                  <span>Net Profit</span>
                  <span className={netProfit >= 0 ? "text-green-700" : "text-red-700"}>
                    {netProfit.toFixed(2)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="balance-sheet">
            <Card>
              <CardHeader>
                <CardTitle>Balance Sheet</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">As at {formatDay(bsAsAt)}</p>
              </CardHeader>
              <CardContent className="space-y-6">
                <ReportDateBar mode="as-at" today={today} date={bsAsAt} onChange={setBsAsAt} />
                <div>
                  <h3 className="mb-2 font-medium">Assets</h3>
                  {assetRows.map((r) => (
                    <div key={r.code} className="flex justify-between py-1 text-sm">
                      <span>{r.name}</span>
                      <span>{r.balance.toFixed(2)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t py-1 text-sm font-medium">
                    <span>Total Assets</span>
                    <span>{totalAssets.toFixed(2)}</span>
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 font-medium">Liabilities</h3>
                  {liabilityRows.map((r) => (
                    <div key={r.code} className="flex justify-between py-1 text-sm">
                      <span>{r.name}</span>
                      <span>{r.balance.toFixed(2)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t py-1 text-sm font-medium">
                    <span>Total Liabilities</span>
                    <span>{totalLiabilities.toFixed(2)}</span>
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 font-medium">Equity</h3>
                  {equityRows.map((r) => (
                    <div key={r.code} className="flex justify-between py-1 text-sm">
                      <span>{r.name}</span>
                      <span>{r.balance.toFixed(2)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between py-1 text-sm">
                    <span>Retained Earnings (net profit to date)</span>
                    <span>{bs.netProfit.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t py-1 text-sm font-medium">
                    <span>Total Equity</span>
                    <span>{totalEquity.toFixed(2)}</span>
                  </div>
                </div>
                <div className="flex justify-between border-t-2 pt-2 text-base font-semibold">
                  <span>Assets = Liabilities + Equity?</span>
                  <span
                    className={
                      Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01
                        ? "text-green-700"
                        : "text-red-700"
                    }
                  >
                    {totalAssets.toFixed(2)}{" "}
                    {Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.01 ? "=" : "≠"}{" "}
                    {(totalLiabilities + totalEquity).toFixed(2)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="aging">
            <p className="mb-3 text-sm text-muted-foreground">
              As at today ({formatDay(today)}). Ageing shows what is owed now; it has no date filter
              because invoice and bill statuses are not stored with the date they changed.
            </p>
            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>Accounts Receivable Aging</CardTitle>
                    <CsvButton
                      name="ar-aging"
                      headers={["Client", "Due date", "Bucket", "Owed"]}
                      rows={arAging.map((r) => [r.party, r.dueDate, r.bucket, round2(r.remaining)])}
                    />
                  </div>
                </CardHeader>
                <CardContent>
                  {agingLoading ? (
                    <p className="text-sm text-muted-foreground">Loading…</p>
                  ) : arAging.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No unpaid invoices.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2">Client</th>
                          <th className="py-2">Due Date</th>
                          <th className="py-2">Bucket</th>
                          <th className="py-2 text-right">Owed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {arAging.map((row) => (
                          <tr
                            key={row.id}
                            className="cursor-pointer border-b hover:bg-muted/50"
                            tabIndex={0}
                            role="button"
                            title="View invoices and payments"
                            onClick={() =>
                              setParty({ kind: "client", id: row.partyId, name: row.party })
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter")
                                setParty({ kind: "client", id: row.partyId, name: row.party });
                            }}
                          >
                            <td className="py-2">{row.party}</td>
                            <td className="py-2">{row.dueDate ?? "—"}</td>
                            <td className="py-2">
                              <span
                                className={
                                  row.bucket === "current"
                                    ? "text-muted-foreground"
                                    : row.bucket === "90+"
                                      ? "font-medium text-red-700"
                                      : "text-amber-700"
                                }
                              >
                                {row.bucket}
                              </span>
                            </td>
                            <td className="py-2 text-right">{row.remaining.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="font-semibold">
                          <td colSpan={3} className="py-2">
                            Total
                          </td>
                          <td className="py-2 text-right">
                            {arAging.reduce((s, r) => s + r.remaining, 0).toFixed(2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>Accounts Payable Aging</CardTitle>
                    <CsvButton
                      name="ap-aging"
                      headers={["Vendor", "Due date", "Bucket", "Owed"]}
                      rows={apAging.map((r) => [r.party, r.dueDate, r.bucket, round2(r.remaining)])}
                    />
                  </div>
                </CardHeader>
                <CardContent>
                  {agingLoading ? (
                    <p className="text-sm text-muted-foreground">Loading…</p>
                  ) : apAging.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No unpaid bills.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-muted-foreground">
                          <th className="py-2">Vendor</th>
                          <th className="py-2">Due Date</th>
                          <th className="py-2">Bucket</th>
                          <th className="py-2 text-right">Owed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {apAging.map((row) => (
                          <tr
                            key={row.id}
                            className="cursor-pointer border-b hover:bg-muted/50"
                            tabIndex={0}
                            role="button"
                            title="View bills and payments"
                            onClick={() =>
                              setParty({ kind: "vendor", id: row.partyId, name: row.party })
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter")
                                setParty({ kind: "vendor", id: row.partyId, name: row.party });
                            }}
                          >
                            <td className="py-2">{row.party}</td>
                            <td className="py-2">{row.dueDate ?? "—"}</td>
                            <td className="py-2">
                              <span
                                className={
                                  row.bucket === "current"
                                    ? "text-muted-foreground"
                                    : row.bucket === "90+"
                                      ? "font-medium text-red-700"
                                      : "text-amber-700"
                                }
                              >
                                {row.bucket}
                              </span>
                            </td>
                            <td className="py-2 text-right">{row.remaining.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="font-semibold">
                          <td colSpan={3} className="py-2">
                            Total
                          </td>
                          <td className="py-2 text-right">
                            {apAging.reduce((s, r) => s + r.remaining, 0).toFixed(2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      )}
      <PartyDialog party={party} onClose={() => setParty(null)} />
    </div>
  );
}
