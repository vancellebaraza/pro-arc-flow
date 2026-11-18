import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { useMyRoles } from "@/lib/auth";
import {
  EditPaymentDialog,
  type EditableAllocation,
  type EditablePayment,
} from "@/components/accountant/EditPaymentDialog";
import { CsvButton } from "@/components/accountant/CsvButton";
import { ReportDateBar } from "@/components/accountant/ReportDateBar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/errorMessage";
import { formatDay, nairobiToday } from "@/lib/generalLedger";
import {
  RecordPaymentDialog,
  type PayableInvoice,
} from "@/components/accountant/RecordPaymentDialog";

export const Route = createFileRoute("/_authenticated/accountant/payments")({
  component: PaymentsPage,
});

// Filtering and sorting happen in the query, so they cover every payment, not just the newest few.
const PAYMENTS_LIMIT = 200;

interface PaymentRecord {
  id: string;
  amount: number;
  method: string | null;
  received_date: string;
  reference: string | null;
  deposit_account_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  allocations: EditableAllocation[];
}

function PaymentsPage() {
  const [openInvoices, setOpenInvoices] = useState<PayableInvoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [recording, setRecording] = useState<PayableInvoice | null>(null);
  const [editing, setEditing] = useState<EditablePayment | null>(null);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [today] = useState(() => nairobiToday());
  // Payment date filter (YYYY-MM-DD, empty = no limit) and sort direction. Newest first by default.
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  // Only the latest request may write results, so a slow older one cannot overwrite a newer one.
  const paymentsReq = useRef(0);
  const queryClient = useQueryClient();
  const { roles } = useMyRoles();
  const canEdit = roles.includes("admin") || roles.includes("accountant");

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    void loadPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, sortDir]);

  async function loadData() {
    setLoading(true);

    const { data: invoices, error: invError } = await supabase
      .from("invoices")
      .select(
        "id,invoice_number,total,client_id,client_display_name,status,job_number,project_title,site_location",
      )
      .in("status", ["sent", "partially_paid"]) // void invoices are excluded by this status list
      .neq("status", "void");

    if (invError) {
      toast.error(errorMessage(invError, "Could not load open invoices."));
      setLoading(false);
      return;
    }

    const { data: allocations } = await supabase
      .from("payment_allocations")
      .select("invoice_id,amount_applied,payments!inner(voided_at)")
      .is("payments.voided_at", null);

    const paidMap = new Map<string, number>();
    for (const a of allocations ?? []) {
      paidMap.set(a.invoice_id, (paidMap.get(a.invoice_id) ?? 0) + Number(a.amount_applied));
    }

    const clientIds = [...new Set((invoices ?? []).map((i) => i.client_id).filter(Boolean))];
    const { data: profiles } =
      clientIds.length > 0
        ? await supabase.from("profiles").select("id,full_name").in("id", clientIds)
        : { data: [] };
    const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name as string | null]));

    const open = (invoices ?? [])
      .map((inv) => ({
        id: inv.id,
        invoice_number: inv.invoice_number,
        total: Number(inv.total) || 0,
        client_id: inv.client_id,
        client_name: inv.client_display_name ?? names.get(inv.client_id) ?? null,
        job_number: (inv as { job_number?: string | null }).job_number ?? null,
        project_title: (inv as { project_title?: string | null }).project_title ?? null,
        site_location: (inv as { site_location?: string | null }).site_location ?? null,
        paid_so_far: paidMap.get(inv.id) ?? 0,
      }))
      .filter((inv) => inv.paid_so_far < inv.total);

    setOpenInvoices(open);
    setLoading(false);
  }

  async function loadPayments() {
    const req = ++paymentsReq.current;
    setPaymentsLoading(true);

    let query = supabase
      .from("payments")
      .select(
        "id,amount,method,received_date,reference,deposit_account_id,voided_at,void_reason,payment_allocations(invoice_id,amount_applied)",
      );
    if (from) query = query.gte("received_date", from);
    if (to) query = query.lte("received_date", to);
    const { data: paymentData, error: payError } = await query
      .order("received_date", { ascending: sortDir === "asc" })
      .order("created_at", { ascending: sortDir === "asc" })
      .limit(PAYMENTS_LIMIT);

    if (req !== paymentsReq.current) return;
    if (payError) {
      toast.error(errorMessage(payError, "Could not load payments."));
    } else {
      type Row = Omit<PaymentRecord, "allocations"> & {
        payment_allocations: { invoice_id: string; amount_applied: number }[] | null;
      };
      const rows = (paymentData ?? []) as unknown as Row[];
      const invoiceIds = [
        ...new Set(rows.flatMap((r) => (r.payment_allocations ?? []).map((a) => a.invoice_id))),
      ];
      const invoiceInfo = new Map<
        string,
        {
          invoice_number: string;
          total: number;
          job_number: string | null;
          project_title: string | null;
          site_location: string | null;
        }
      >();
      const livePaid = new Map<string, number>();
      if (invoiceIds.length > 0) {
        const { data: invRows } = await supabase
          .from("invoices")
          .select("id,invoice_number,total,job_number,project_title,site_location")
          .in("id", invoiceIds);
        for (const i of (invRows ?? []) as any[]) {
          invoiceInfo.set(i.id, {
            invoice_number: i.invoice_number,
            total: Number(i.total) || 0,
            job_number: i.job_number ?? null,
            project_title: i.project_title ?? null,
            site_location: i.site_location ?? null,
          });
        }
        const { data: liveAllocs } = await supabase
          .from("payment_allocations")
          .select("invoice_id,amount_applied,payments!inner(voided_at)")
          .in("invoice_id", invoiceIds)
          .is("payments.voided_at", null);
        for (const a of liveAllocs ?? []) {
          livePaid.set(a.invoice_id, (livePaid.get(a.invoice_id) ?? 0) + Number(a.amount_applied));
        }
      }
      if (req !== paymentsReq.current) return;
      setPayments(
        rows.map((r) => ({
          id: r.id,
          amount: Number(r.amount) || 0,
          method: r.method ?? null,
          received_date: r.received_date,
          reference: r.reference ?? null,
          deposit_account_id: r.deposit_account_id ?? null,
          voided_at: r.voided_at ?? null,
          void_reason: r.void_reason ?? null,
          allocations: (r.payment_allocations ?? []).map((a) => {
            const info = invoiceInfo.get(a.invoice_id);
            const applied = Number(a.amount_applied) || 0;
            // A reversed payment is not counted in livePaid, so only live ones add this back.
            const others = (livePaid.get(a.invoice_id) ?? 0) - (r.voided_at ? 0 : applied);
            return {
              invoice_id: a.invoice_id,
              invoice_number: info?.invoice_number ?? "Invoice",
              job_number: info?.job_number ?? null,
              project_title: info?.project_title ?? null,
              site_location: info?.site_location ?? null,
              amount_applied: applied,
              balance_excluding_this: Math.round(((info?.total ?? 0) - others) * 100) / 100,
            };
          }),
        })),
      );
    }

    if (req === paymentsReq.current) setPaymentsLoading(false);
  }

  async function refreshAll() {
    await Promise.all([loadData(), loadPayments()]);
  }

  return (
    <div className="fade-in flex flex-col gap-5">
      <div>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight">Payments</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Record client payments against open invoices. Posts to the ledger immediately.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Open invoices</CardTitle>
            <CsvButton
              name="open-invoices"
              headers={["Invoice", "Client", "Total", "Paid", "Owed"]}
              rows={openInvoices.map((i) => [
                i.invoice_number,
                i.client_name,
                i.total,
                i.paid_so_far,
                Math.round((i.total - i.paid_so_far) * 100) / 100,
              ])}
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading…</div>
          ) : openInvoices.length === 0 ? (
            <div className="text-sm text-muted-foreground">No open invoices.</div>
          ) : (
            <div className="space-y-2">
              {openInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between rounded-lg border p-4"
                >
                  <div>
                    <div className="font-medium">
                      {inv.invoice_number}
                      {inv.job_number ? ` · ${inv.job_number}` : ""}
                      {inv.client_name ? ` — ${inv.client_name}` : ""}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Total {inv.total.toFixed(2)} • Paid {inv.paid_so_far.toFixed(2)} • Owed{" "}
                      {(inv.total - inv.paid_so_far).toFixed(2)}
                    </div>
                  </div>
                  <Button onClick={() => setRecording(inv)}>Record payment</Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Recent payments</CardTitle>
            <CsvButton
              name="payments"
              headers={["Payment date", "Amount", "Method", "Reference"]}
              rows={payments
                .filter((p) => !p.voided_at)
                .map((p) => [p.received_date, Number(p.amount), p.method, p.reference])}
            />
          </div>
        </CardHeader>
        <CardContent>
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
          {paymentsLoading && payments.length === 0 ? (
            <div className="text-sm text-muted-foreground">Loading…</div>
          ) : payments.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              {from || to ? "No payments in this date range." : "No payments recorded yet."}
            </div>
          ) : (
            <div
              className={paymentsLoading ? "opacity-60 transition-opacity" : "transition-opacity"}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead
                      aria-sort={sortDir === "desc" ? "descending" : "ascending"}
                      className="whitespace-nowrap"
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium hover:text-foreground"
                        onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
                        title={
                          sortDir === "desc"
                            ? "Newest first. Click for oldest first."
                            : "Oldest first. Click for newest first."
                        }
                      >
                        Payment date
                        {sortDir === "desc" ? (
                          <ArrowDown className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUp className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">Status and actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p.id} className={p.voided_at ? "opacity-70" : ""}>
                      <TableCell className="whitespace-nowrap">
                        <span className={p.voided_at ? "line-through" : ""}>
                          {formatDay(p.received_date)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <span className={p.voided_at ? "line-through" : ""}>
                          {Number(p.amount).toFixed(2)}
                        </span>
                      </TableCell>
                      <TableCell className="break-words">{p.method ?? ""}</TableCell>
                      <TableCell className="break-words">{p.reference ?? ""}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {p.voided_at && (
                            <>
                              <Badge variant="outline" className="bg-muted text-muted-foreground">
                                Reversed
                              </Badge>
                              {p.void_reason && (
                                <span className="text-xs text-muted-foreground">
                                  {p.void_reason}
                                </span>
                              )}
                            </>
                          )}
                          {canEdit && !p.voided_at && (
                            <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                              Edit
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {payments.length >= PAYMENTS_LIMIT && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Showing the first {PAYMENTS_LIMIT} payments. Narrow the date range to see others.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <RecordPaymentDialog
        invoice={recording}
        onClose={() => setRecording(null)}
        onDone={() => refreshAll()}
      />

      <EditPaymentDialog
        payment={editing}
        onClose={() => setEditing(null)}
        onDone={async () => {
          await refreshAll();
          // Other accounts pages (ledger, invoices, cashbook) read the same tables; drop any cached copies.
          await queryClient.invalidateQueries();
        }}
      />
    </div>
  );
}
