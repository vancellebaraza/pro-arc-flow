import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, FileDown, FileSpreadsheet, FileText, PauseCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoProjectsMatch, ProjectSearchBar } from "@/components/ProjectSearchBar";
import { errorMessage } from "@/lib/errorMessage";
import { formatDay, nairobiToday } from "@/lib/generalLedger";
import { localDateStamp } from "@/lib/csv";
import { kes, lineTotals, marginText, revenueSplit, statusText, type PnlLine } from "@/lib/projectPnl";
import { JournalAdjustmentsTable } from "@/components/accountant/JournalAdjustmentsTable";
import { STATUS_LABEL } from "@/lib/services";
import {
  STATE_META,
  filterCards,
  loadAccountCards,
  loadProjectAccounts,
  stageText,
  sumMoney,
  type AccountCard,
  type CardFilter,
  type FinState,
  type ProjectAccounts,
} from "@/lib/projectAccounts";

const tone = (n: number) => (n < 0 ? "text-red-600 dark:text-red-400" : n > 0 ? "text-emerald-600 dark:text-emerald-400" : "");
const STATES: FinState[] = ["green", "amber", "red", "grey", "blue"];
const NO_CARDS: AccountCard[] = [];
type QuotedVsActualPdfModule = typeof import("@/lib/projectAccountsPdf");
let quotedVsActualPdfModulePromise: Promise<QuotedVsActualPdfModule> | null = null;

function loadQuotedVsActualPdfModule(): Promise<QuotedVsActualPdfModule> {
  if (!quotedVsActualPdfModulePromise) {
    quotedVsActualPdfModulePromise = import("@/lib/projectAccountsPdf").catch((error: unknown) => {
      quotedVsActualPdfModulePromise = null;
      throw error;
    });
  }
  return quotedVsActualPdfModulePromise;
}

/** Project Accounts: a grid of project cards, and the full accounts of one project. */
export function ProjectAccountsPage() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<CardFilter>("all");
  const scrollY = useRef(0);

  const open = useCallback((id: string) => {
    scrollY.current = window.scrollY;
    setOpenId(id);
    window.scrollTo({ top: 0 });
  }, []);
  const back = useCallback(() => {
    setOpenId(null);
    requestAnimationFrame(() => window.scrollTo({ top: scrollY.current }));
  }, []);

  if (openId) return <ProjectAccountsDetail projectId={openId} onBack={back} />;
  return <CardsView q={q} setQ={setQ} filter={filter} setFilter={setFilter} onOpen={open} />;
}

// ---------------------------------------------------------------- cards

function CardsView({
  q,
  setQ,
  filter,
  setFilter,
  onOpen,
}: {
  q: string;
  setQ: (v: string) => void;
  filter: CardFilter;
  setFilter: (v: CardFilter) => void;
  onOpen: (id: string) => void;
}) {
  const { data, isPending, error } = useQuery<AccountCard[]>({
    queryKey: ["project-accounts-cards"],
    staleTime: 30_000,
    refetchOnMount: "always",
    queryFn: loadAccountCards,
  });
  const cards = data ?? NO_CARDS;
  const shown = useMemo(() => filterCards(cards, q, filter), [cards, q, filter]);

  const stages = useMemo(
    () => Object.keys(STATUS_LABEL).filter((s) => cards.some((c) => c.status === s)),
    [cards],
  );

  return (
    <div className="fade-in relative">
      <div className="acct-stage pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px]" aria-hidden />
      <div className="mb-4">
        <h1 className="font-display text-[1.75rem] font-bold leading-tight">Project Accounts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Revenue, costs and profit for every project. Open a card for its invoices, bills and payments.
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-start gap-3">
        <ProjectSearchBar
          className="min-w-[260px] flex-1"
          value={q}
          onChange={setQ}
          shown={shown.length}
          total={cards.length}
          placeholder="Search job no., title, client, location…"
        />
        <Select value={filter} onValueChange={(v) => setFilter(v as CardFilter)}>
          <SelectTrigger className="w-[220px]" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectGroup>
              <SelectLabel>Financial state</SelectLabel>
              {STATES.map((s) => (
                <SelectItem key={s} value={`state:${s}`}>
                  {STATE_META[s].label}
                </SelectItem>
              ))}
            </SelectGroup>
            {stages.length > 0 && (
              <SelectGroup>
                <SelectLabel>Project stage</SelectLabel>
                {stages.map((s) => (
                  <SelectItem key={s} value={`stage:${s}`}>
                    {STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
          </SelectContent>
        </Select>
      </div>

      <ul className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Card colours">
        {STATES.map((s) => (
          <li key={s} className="flex items-center gap-1.5" title={STATE_META[s].hint}>
            <span className={`h-2.5 w-2.5 rounded-full ${STATE_META[s].dot}`} aria-hidden />
            {STATE_META[s].label}
          </li>
        ))}
      </ul>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          Could not load: {errorMessage(error, "Could not load the projects.")}
        </p>
      ) : isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : shown.length === 0 ? (
        cards.length === 0 ? (
          <div className="rounded-xl border bg-card p-6 text-center text-muted-foreground">No projects found.</div>
        ) : (
          <NoProjectsMatch
            onClear={() => {
              setQ("");
              setFilter("all");
            }}
          />
        )
      ) : (
        <ul className="mb-5 grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(380px,100%),1fr))]">
          {shown.map((card) => (
            <li key={card.project_id}>
              <ProjectCard card={card} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProjectCard({ card, onOpen }: { card: AccountCard; onOpen: (id: string) => void }) {
  const [pressed, setPressed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  // A short press (scale down and back), then open. Keyboard and reduced-motion users open at once.
  function handleClick(e: React.MouseEvent) {
    const instant = e.detail === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (instant) return onOpen(card.project_id);
    setPressed(true);
    timer.current = setTimeout(() => {
      setPressed(false);
      onOpen(card.project_id);
    }, 150);
  }

  const meta = STATE_META[card.state];
  const figure = (label: string, value: number, color?: string) => (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-0.5 truncate text-[15px] font-semibold tabular-nums ${color ?? ""}`}>{kes(value)}</div>
    </div>
  );

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`acct-card relative flex h-full w-full flex-col overflow-hidden rounded-[20px] p-5 pl-6 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6 md:pl-7 ${pressed ? "is-pressed" : ""}`}
    >
      <span className={`absolute inset-y-0 left-0 w-1.5 ${meta.bar}`} aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="min-w-0 break-words text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
          {card.job_number ?? "No job no."}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {card.on_hold && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              <PauseCircle className="h-3 w-3" aria-hidden />
              On hold
            </span>
          )}
          <span className="rounded-full border bg-background/60 px-2 py-0.5 text-[11px] font-medium">
            {stageText(card.status)}
          </span>
        </div>
      </div>
      <h3 className="mt-3 line-clamp-2 text-lg font-semibold leading-snug">{card.title ?? "Untitled project"}</h3>
      <p className="mt-1 truncate text-sm text-muted-foreground">{card.location ?? "—"}</p>

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-border/60 pt-3">
        {card.invoiced || card.costs !== 0 ? (
          <>
            {figure("Revenue", card.revenue)}
            {figure("Costs", card.costs)}
            {figure("Profit", card.profit, card.profit < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400")}
          </>
        ) : (
          <p className="col-span-3 text-sm text-muted-foreground">Not invoiced</p>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between pt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${meta.dot}`} aria-hidden />
          {meta.label}
        </span>
        <ArrowRight className="h-4 w-4" aria-hidden />
      </div>
    </button>
  );
}

// ---------------------------------------------------------------- detail

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="acct-card rounded-2xl p-4">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular-nums ${color ?? ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

interface Col<T> {
  head: string;
  right?: boolean;
  cell: (row: T) => ReactNode;
  foot?: ReactNode;
}

function Table<T>({
  title,
  rows,
  cols,
  empty,
  footLabel,
  footSpan = 1,
  testId,
  headerAction,
  rowAction,
}: {
  title: string;
  rows: T[];
  cols: Col<T>[];
  empty: string;
  footLabel: string;
  /** How many leading columns the "Subtotal" label spans. */
  footSpan?: number;
  testId: string;
  headerAction?: ReactNode;
  rowAction?: (row: T) => ReactNode;
}) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {headerAction}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[640px] text-sm" data-testid={testId}>
          <thead>
            <tr className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              {cols.map((c) => (
                <th key={c.head} className={`p-2 font-normal ${c.right ? "text-right" : ""}`}>
                  {c.head}
                </th>
              ))}
              {rowAction && <th className="p-2 text-right font-normal">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols.length + (rowAction ? 1 : 0)} className="p-3 text-muted-foreground">
                  {empty}
                </td>
              </tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i} className="border-b last:border-b-0">
                  {cols.map((c) => (
                    <td key={c.head} className={`p-2 align-top ${c.right ? "whitespace-nowrap text-right tabular-nums" : ""}`}>
                      {c.cell(r)}
                    </td>
                  ))}
                  {rowAction && <td className="p-2 text-right">{rowAction(r)}</td>}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 bg-muted/30 font-semibold">
              <td colSpan={footSpan} className="p-2">
                {footLabel}
              </td>
              {cols.slice(footSpan).map((c) => (
                <td key={c.head} className={`p-2 ${c.right ? "whitespace-nowrap text-right tabular-nums" : ""}`}>
                  {c.foot ?? ""}
                </td>
              ))}
              {rowAction && <td className="p-2" />}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function ProjectAccountsDetail({ projectId, onBack }: { projectId: string; onBack: () => void }) {
  const [data, setData] = useState<ProjectAccounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"xlsx" | "pdf" | "quoted-vs-actual" | "quoted-vs-actual-all" | null>(null);
  const [busyLineKey, setBusyLineKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    loadProjectAccounts(projectId)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => {
        if (cancelled) return;
        const msg = errorMessage(e, "Could not load this project's accounts.");
        setError(msg);
        toast.error(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const voidBills = data?.bills.filter((bill) => bill.status.toLowerCase() === "void") ?? [];
  const voidBillAmount = sumMoney(voidBills.map((bill) => bill.amount));
  const voidBillPaid = sumMoney(voidBills.map((bill) => bill.paid));
  const detailWithVoid = data
    ? {
        ...data.detail,
        costs: sumMoney([data.detail.costs, -voidBillAmount]),
        paid_out: sumMoney([data.detail.paid_out, -voidBillPaid]),
        cash_position: sumMoney([data.detail.cash_position, voidBillPaid]),
        profit: sumMoney([data.detail.profit, voidBillAmount]),
        margin_pct:
          data.detail.revenue === 0
            ? null
            : (sumMoney([data.detail.profit, voidBillAmount]) / data.detail.revenue) * 100,
      }
    : null;
  const quotedVsActualLines =
    data?.lines.map((line) => {
      const voidActual = sumMoney(
        voidBills
          .filter((bill) =>
            line.line_key === "labour"
              ? bill.is_quoted_labour
              : line.line_key === "other"
                ? !bill.quotation_item_id && !bill.is_quoted_labour
                : bill.quotation_item_id === line.line_key,
          )
          .map((bill) => bill.amount),
      );
      const actual = sumMoney([line.actual, -voidActual]);
      return { ...line, actual, profit: sumMoney([line.quoted, -actual]) };
    }) ?? [];

  async function exportFile(kind: "xlsx" | "pdf") {
    if (!data || busy) return;
    setBusy(kind);
    try {
      const generated = nairobiToday();
      const job = (data.detail.project.job_number ?? "project").replace(/[^\w-]+/g, "-");
      let blob: Blob;
      let name: string;
      if (kind === "xlsx") {
        const { buildProjectAccountsXlsx } = await import("@/lib/projectAccountsXlsx");
        blob = await buildProjectAccountsXlsx({ data, generated });
        name = `FusionPro-ProjectAccounts_${job}_${localDateStamp()}.xlsx`;
      } else {
        const { buildProjectAccountsPdf } = await import("@/lib/projectAccountsPdf");
        blob = (await buildProjectAccountsPdf({ data, generated })).blob;
        name = `FusionPro-ProjectAccounts_${job}_${localDateStamp()}.pdf`;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e: unknown) {
      toast.error(errorMessage(e, kind === "xlsx" ? "Could not build the Excel file." : "Could not build the PDF."));
    } finally {
      setBusy(null);
    }
  }

  async function exportQuotedVsActual(lineKey?: string) {
    if (!data || busy) return;
    const line = lineKey ? quotedVsActualLines.find((item) => item.line_key === lineKey) : undefined;
    if (lineKey && !line) return;
    const task = lineKey ? "quoted-vs-actual" : "quoted-vs-actual-all";
    setBusy(task);
    setBusyLineKey(lineKey ?? null);
    try {
      const { buildQuotedVsActualPdf } = await loadQuotedVsActualPdfModule();
      const { blob } = await buildQuotedVsActualPdf({
        data,
        lines: quotedVsActualLines,
        selectedLine: line,
        generated: nairobiToday(),
      });
      const safePart = (value: string) => value.trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
      const job = safePart(data.detail.project.job_number ?? "project");
      const section = line ? safePart(line.description) : "all";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `FusionPro-${job}-${section}-quoted-vs-actual.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e: unknown) {
      toast.error(errorMessage(e, "Could not build the quoted vs actual PDF."));
    } finally {
      setBusy(null);
      setBusyLineKey(null);
    }
  }

  const backButton = (
    <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 mb-3">
      <ArrowLeft className="mr-1 h-4 w-4" />
      Back to projects
    </Button>
  );

  if (error) {
    return (
      <div className="fade-in">
        {backButton}
        <p className="text-sm text-red-600" role="alert">
          Could not load: {error}
        </p>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="fade-in">
        {backButton}
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }

  const d = detailWithVoid ?? data.detail;
  const detail = d;
  const lt = lineTotals(quotedVsActualLines);
  const showEng = quotedVsActualLines.some((l) => l.engineer_actual !== null);
  const invSum = (f: (i: (typeof d.invoices)[number]) => number) => sumMoney(d.invoices.map(f));

  return (
    <div className="fade-in" data-testid="project-accounts-detail">
      {backButton}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
            <span>{d.project.job_number ?? "No job number"}</span>
            <span className="rounded-full border bg-background/60 px-2 py-0.5 text-[11px] normal-case tracking-normal">
              {stageText(d.project.status)}
            </span>
            {d.project.on_hold && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-500/10 px-2 py-0.5 text-[11px] normal-case tracking-normal text-amber-700 dark:text-amber-300">
                <PauseCircle className="h-3 w-3" aria-hidden />
                On hold
              </span>
            )}
          </div>
          <h1 className="mt-1 font-display text-[1.75rem] font-bold leading-tight">{d.project.title ?? "Untitled project"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {[d.project.location, data.clientName && `Client: ${data.clientName}`, data.billTo && `Bill to: ${data.billTo}`]
              .filter(Boolean)
              .join("  ·  ") || "—"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void exportFile("xlsx")}>
            <FileSpreadsheet className="mr-1 h-4 w-4" />
            {busy === "xlsx" ? "Building Excel…" : "Export Excel"}
          </Button>
          <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void exportFile("pdf")}>
            <FileText className="mr-1 h-4 w-4" />
            {busy === "pdf" ? "Building PDF…" : "Export PDF"}
          </Button>
        </div>
      </div>

      <div className="acct-stage mt-4 rounded-3xl p-3 sm:p-4">
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(170px,1fr))]">
          <Stat label="Revenue" value={kes(d.revenue)} sub={revenueSplit(d)?.join(", ") ?? "before VAT"} />
          <Stat label="Costs" value={kes(detail.costs)} sub={detail.pending_costs > 0 ? `+ ${kes(detail.pending_costs)} pending` : "approved bills"} />
          <Stat label="Profit" value={kes(detail.profit)} sub={`Margin ${marginText(detail.margin_pct)}`} color={tone(detail.profit)} />
          <Stat label="Received" value={kes(detail.received)} sub="from client" />
          <Stat label="Owed by client" value={kes(detail.receivable)} />
          <Stat label="Owed to vendors" value={kes(detail.payable)} />
          <Stat label="Cash position" value={kes(detail.cash_position)} sub="received − paid out" color={tone(detail.cash_position)} />
        </div>
      </div>

      <Table
        title="Quoted vs actual"
        testId="pa-lines"
        rows={quotedVsActualLines}
        empty="No quotation sections for this project."
        footLabel="Total"
        headerAction={
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => void exportQuotedVsActual()}
          >
            <FileDown className="h-4 w-4" />
            {busy === "quoted-vs-actual-all" ? "Building…" : "Export all"}
          </Button>
        }
        rowAction={(line) => (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={busy !== null}
            onClick={() => void exportQuotedVsActual(line.line_key)}
          >
            <FileDown className="h-3.5 w-3.5" />
            {busy === "quoted-vs-actual" && busyLineKey === line.line_key
              ? "Building…"
              : "Export PDF"}
          </Button>
        )}
        cols={[
          { head: "Section", cell: (l) => l.description },
          { head: "Quoted", right: true, cell: (l) => kes(l.quoted), foot: kes(lt.quoted) },
          { head: "Actual (bills)", right: true, cell: (l) => kes(l.actual), foot: kes(lt.actual) },
          {
            head: "Profit / loss",
            right: true,
            cell: (l) => <span className={`font-medium ${tone(l.profit)}`}>{kes(l.profit)}</span>,
            foot: <span className={tone(lt.profit)}>{kes(lt.profit)}</span>,
          },
          ...(showEng
            ? [
                {
                  head: "Engineer's actual",
                  right: true,
                  cell: (l: (typeof data.lines)[number]) => (
                    <span className="text-xs text-muted-foreground">{l.engineer_actual === null ? "—" : kes(l.engineer_actual)}</span>
                  ),
                  foot: <span className="text-xs text-muted-foreground">{lt.engineer_actual === null ? "—" : kes(lt.engineer_actual)}</span>,
                },
              ]
            : []),
        ]}
      />

      <Table
        title="Invoices"
        testId="pa-invoices"
        rows={d.invoices}
        empty="No invoices for this project."
        footLabel="Subtotal"
        footSpan={3}
        cols={[
          { head: "Invoice", cell: (i) => i.invoice_number },
          { head: "Date", cell: (i) => formatDay(i.issue_date) },
          { head: "Status", cell: (i) => <span className="capitalize">{statusText(i.status)}</span> },
          { head: "Subtotal", right: true, cell: (i) => kes(i.subtotal), foot: kes(invSum((i) => i.subtotal)) },
          { head: "VAT", right: true, cell: (i) => kes(i.vat), foot: kes(invSum((i) => i.vat)) },
          { head: "Total", right: true, cell: (i) => kes(i.total), foot: kes(invSum((i) => i.total)) },
          { head: "Received", right: true, cell: (i) => kes(i.received), foot: kes(invSum((i) => i.received)) },
          {
            head: "Balance",
            right: true,
            cell: (i) => kes(sumMoney([i.total, -i.received])),
            foot: kes(sumMoney([invSum((i) => i.total), -invSum((i) => i.received)])),
          },
        ]}
      />

      <Table
        title="Client payments"
        testId="pa-client-payments"
        rows={data.clientPayments}
        empty="No payments received against these invoices."
        footLabel="Subtotal"
        footSpan={4}
        cols={[
          { head: "Date", cell: (p) => formatDay(p.date) },
          { head: "Method", cell: (p) => <span className="capitalize">{p.method?.replace(/_/g, " ") ?? "—"}</span> },
          { head: "Reference", cell: (p) => p.reference || "—" },
          { head: "Invoice", cell: (p) => p.invoice_number },
          { head: "Amount", right: true, cell: (p) => kes(p.amount), foot: kes(sumMoney(data.clientPayments.map((p) => p.amount))) },
        ]}
      />

      <Table
        title="Bills"
        testId="pa-bills"
        rows={data.bills}
        empty="No bills for this project."
        footLabel="Subtotal"
        footSpan={6}
        cols={[
          { head: "Bill", cell: (b) => b.bill_number ?? "—" },
          { head: "Date", cell: (b) => formatDay(b.bill_date) },
          { head: "Vendor", cell: (b) => b.vendor },
          { head: "Section", cell: (b) => b.section },
          { head: "Account", cell: (b) => b.account },
          { head: "Status", cell: (b) => <span className="capitalize">{statusText(b.status)}</span> },
          {
            head: "Amount",
            right: true,
            cell: (b) => kes(b.amount),
            foot: kes(sumMoney(data.bills.filter((b) => b.status.toLowerCase() !== "void").map((b) => b.amount))),
          },
          {
            head: "Paid",
            right: true,
            cell: (b) => kes(b.paid),
            foot: kes(sumMoney(data.bills.filter((b) => b.status.toLowerCase() !== "void").map((b) => b.paid))),
          },
        ]}
      />

      <Table
        title="Vendor payments"
        testId="pa-vendor-payments"
        rows={data.vendorPayments}
        empty="No payments made against these bills."
        footLabel="Subtotal"
        footSpan={4}
        cols={[
          { head: "Date", cell: (p) => formatDay(p.date) },
          { head: "Payee", cell: (p) => p.payee },
          { head: "Method", cell: (p) => <span className="capitalize">{p.method?.replace(/_/g, " ") ?? "—"}</span> },
          { head: "Account", cell: (p) => p.account },
          { head: "Amount", right: true, cell: (p) => kes(p.amount), foot: kes(sumMoney(data.vendorPayments.map((p) => p.amount))) },
        ]}
      />

      <section className="mt-6" data-testid="pa-adjustments">
        <h2 className="mb-2 font-display text-lg font-bold">Journal adjustments</h2>
        <JournalAdjustmentsTable adjustments={d.adjustments} />
      </section>
    </div>
  );
}
