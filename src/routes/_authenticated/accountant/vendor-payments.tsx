import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { logAudit } from "@/lib/auditLog";
import { getUserCached } from "@/lib/auth-cache";
import { CsvButton } from "@/components/accountant/CsvButton";
import { ConfirmDialog } from "@/components/accountant/ConfirmDialog";
import { errorMessage } from "@/lib/errorMessage";
import { vendorLabel } from "@/lib/pettyCash";
import { formatDay, nairobiToday } from "@/lib/generalLedger";

export const Route = createFileRoute("/_authenticated/accountant/vendor-payments")({
  component: VendorPaymentsPage,
});

interface OpenBill {
  id: string;
  description: string;
  bill_number: string | null;
  amount: number;
  vendor_id: string;
  paid_so_far: number;
  vendor_name: string;
  is_petty: boolean;
  payee_name: string | null;
}

interface PaymentSourceAccount {
  id: string;
  code: string;
  name: string;
}

interface VendorPaymentRecord {
  id: string;
  amount: number;
  method: string | null;
  paid_date: string;
  reference: string | null;
  vendor_name: string | null;
  is_petty: boolean;
  payee_name: string | null;
}

function VendorPaymentsPage() {
  const [openBills, setOpenBills] = useState<OpenBill[]>([]);
  const [payments, setPayments] = useState<VendorPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [recording, setRecording] = useState<OpenBill | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [reference, setReference] = useState("");
  const [payeeName, setPayeeName] = useState("");
  // YYYY-MM-DD, a Nairobi calendar date. Saved as vendor_payments.paid_date, which dates the ledger entry.
  const [paymentDate, setPaymentDate] = useState(() => nairobiToday());
  const [saving, setSaving] = useState(false);
  const [confirmingPay, setConfirmingPay] = useState(false);
  // Synchronous lock against double submit (state updates are async).
  const payInFlight = useRef(false);
  const [sourceAccounts, setSourceAccounts] = useState<PaymentSourceAccount[]>([]);
  const [sourceAccountId, setSourceAccountId] = useState("");

  useEffect(() => {
    void loadData();
  }, []);

  async function loadData() {
    setLoading(true);

    const { data: accountRows } = await supabase
      .from("accounts")
      .select("id,code,name")
      .eq("type", "asset")
      .like("code", "10%")
      .eq("is_active", true)
      .order("code");
    setSourceAccounts(accountRows ?? []);

    const { data: bills, error: billError } = await supabase
      .from("bills")
      .select("id,description,bill_number,amount,vendor_id,status,payee_name,vendors(name,is_petty_cash)")
      .in("status", ["approved", "partially_paid"]);

    if (billError) {
      toast.error(errorMessage(billError, "Could not load bills."));
      setLoading(false);
      return;
    }

    const { data: allocations } = await supabase
      .from("vendor_payment_allocations")
      .select("bill_id,amount_applied");

    const paidMap = new Map<string, number>();
    for (const a of allocations ?? []) {
      paidMap.set(a.bill_id, (paidMap.get(a.bill_id) ?? 0) + Number(a.amount_applied));
    }

    const open = (bills ?? [])
      .map((b) => ({
        id: b.id,
        description: b.description,
        bill_number: b.bill_number,
        amount: Number(b.amount) || 0,
        vendor_id: b.vendor_id,
        paid_so_far: paidMap.get(b.id) ?? 0,
        vendor_name: (b.vendors as unknown as { name: string } | null)?.name ?? "Unknown vendor",
        is_petty: !!(b.vendors as unknown as { is_petty_cash: boolean } | null)?.is_petty_cash,
        payee_name: (b.payee_name as string | null) ?? null,
      }))
      .filter((b) => b.paid_so_far < b.amount);

    setOpenBills(open);

    const { data: paymentData, error: payError } = await supabase
      .from("vendor_payments")
      .select("id,amount,method,paid_date,reference,payee_name,vendors(name,is_petty_cash)")
      .order("paid_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20);

    if (payError) {
      toast.error(errorMessage(payError, "Could not load vendor payments."));
    } else {
      setPayments(
        (paymentData ?? []).map((p) => ({
          id: p.id,
          amount: p.amount,
          method: p.method,
          paid_date: p.paid_date,
          reference: p.reference,
          payee_name: (p.payee_name as string | null) ?? null,
          vendor_name: (p.vendors as unknown as { name: string } | null)?.name ?? null,
          is_petty: !!(p.vendors as unknown as { is_petty_cash: boolean } | null)?.is_petty_cash,
        })),
      );
    }

    setLoading(false);
  }

  function openRecordDialog(bill: OpenBill) {
    setRecording(bill);
    setAmount((bill.amount - bill.paid_so_far).toFixed(2));
    setMethod("");
    setReference("");
    setPaymentDate(nairobiToday());
    setPayeeName(bill.is_petty ? (bill.payee_name ?? "") : "");
    // Petty cash bills default to 1010 Petty Cash; everything else to the bank. Still changeable.
    const defaultCode = bill.is_petty ? "1010" : "1000";
    const preferred = sourceAccounts.find((a) => a.code === defaultCode);
    setSourceAccountId(preferred?.id ?? sourceAccounts[0]?.id ?? "");
  }

  // Date checks shared by the review step and the save, so a bad date never reaches the database.
  function dateProblem(): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) return "Enter the payment date.";
    if (paymentDate > nairobiToday()) return "The payment date cannot be in the future.";
    return null;
  }

  function reviewPayment() {
    const problem = dateProblem();
    if (problem) {
      toast.error(problem);
      return;
    }
    setConfirmingPay(true);
  }

  async function handleRecordPayment() {
    if (!recording || payInFlight.current) return;
    const problem = dateProblem();
    if (problem) {
      toast.error(problem);
      return;
    }
    const amt = Number(amount);
    if (Number.isNaN(amt) || amt <= 0) {
      toast.error("Enter a valid amount.");
      return;
    }
    const remaining = recording.amount - recording.paid_so_far;
    if (amt > remaining + 0.01) {
      toast.error(`Amount exceeds what's owed (${remaining.toFixed(2)}).`);
      return;
    }
    if (!sourceAccountId) {
      toast.error("Pick which account this payment came from.");
      return;
    }

    payInFlight.current = true;
    setSaving(true);
    try {
      const { data: userData } = await getUserCached();

      const { data: paymentData, error: paymentError } = await supabase
        .from("vendor_payments")
        .insert({
          vendor_id: recording.vendor_id,
          amount: amt,
          method: method.trim() || null,
          reference: reference.trim() || null,
          payment_account_id: sourceAccountId,
          paid_date: paymentDate,
          payee_name: recording.is_petty ? payeeName.trim() || null : null,
          created_by: userData.user?.id ?? null,
        })
        .select("id")
        .single();

      if (paymentError || !paymentData?.id) {
        throw paymentError ?? new Error("Could not create vendor payment.");
      }

      const { error: allocError } = await supabase.from("vendor_payment_allocations").insert({
        vendor_payment_id: paymentData.id,
        bill_id: recording.id,
        amount_applied: amt,
      });

      if (allocError) {
        throw allocError;
      }

      const newTotal = recording.paid_so_far + amt;
      const newStatus: "paid" | "partially_paid" = newTotal >= recording.amount ? "paid" : "partially_paid";
      await supabase.from("bills").update({ status: newStatus }).eq("id", recording.id);

      toast.success("Vendor payment recorded and posted to the ledger.");
      void logAudit("vendor_payments", paymentData.id, "insert", null, {
        bill_id: recording.id,
        amount: amt,
        paid_date: paymentDate,
        method: method.trim() || null,
      });
      setRecording(null);
      await loadData();
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Could not record the vendor payment."));
    } finally {
      payInFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="fade-in flex flex-col gap-5">
      <div>
        <h1 className="font-display text-[1.75rem] font-bold leading-tight">Vendor Payments</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Record payments to vendors against approved bills. Posts to the ledger immediately.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Unpaid bills</CardTitle>
            <CsvButton
              name="unpaid-bills"
              headers={["Bill number", "Vendor", "Description", "Amount", "Paid", "Owed"]}
              rows={openBills.map((b) => [
                b.bill_number,
                vendorLabel(b.vendor_name, b.is_petty, b.payee_name),
                b.description,
                b.amount,
                b.paid_so_far,
                Math.round((b.amount - b.paid_so_far) * 100) / 100,
              ])}
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading…</div>
          ) : openBills.length === 0 ? (
            <div className="text-sm text-muted-foreground">No unpaid bills.</div>
          ) : (
            <div className="space-y-2">
              {openBills.map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-lg border p-4">
                  <div>
                    <div className="font-medium">{b.description}</div>
                    <div className="text-sm text-muted-foreground">
                      {vendorLabel(b.vendor_name, b.is_petty, b.payee_name)}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Amount {b.amount.toFixed(2)} • Paid {b.paid_so_far.toFixed(2)} • Owed{" "}
                      {(b.amount - b.paid_so_far).toFixed(2)}
                      {b.bill_number ? ` • Ref: ${b.bill_number}` : ""}
                    </div>
                  </div>
                  <Button onClick={() => openRecordDialog(b)}>Record payment</Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Recent vendor payments</CardTitle>
            <CsvButton
              name="vendor-payments"
              headers={["Payment date", "Vendor", "Amount", "Method", "Reference"]}
              rows={payments.map((p) => [
                p.paid_date,
                p.vendor_name ? vendorLabel(p.vendor_name, p.is_petty, p.payee_name) : "",
                Number(p.amount),
                p.method,
                p.reference,
              ])}
            />
          </div>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <div className="text-sm text-muted-foreground">No vendor payments recorded yet.</div>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div key={p.id} className="flex items-center gap-4 rounded-lg border p-4 text-sm">
                  <span className="w-28 shrink-0 font-medium" title="Payment date">
                    {formatDay(p.paid_date)}
                  </span>
                  <span>
                    {p.vendor_name ? `${vendorLabel(p.vendor_name, p.is_petty, p.payee_name)} • ` : ""}
                    {p.amount.toFixed(2)} {p.method ? `via ${p.method}` : ""} {p.reference ? `• ${p.reference}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={recording !== null} onOpenChange={(open) => !open && setRecording(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record vendor payment</DialogTitle>
            <DialogDescription>{recording?.description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {recording?.is_petty && (
              <div className="space-y-2" data-testid="petty-payee-payment">
                <Label htmlFor="vpPayee">Paid to (name)</Label>
                <Input
                  id="vpPayee"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Person being paid"
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>Amount</Label>
              <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="vp-date">Payment date</Label>
              <Input
                id="vp-date"
                type="date"
                required
                max={nairobiToday()}
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                The day the money was paid. This is the date the ledger entry is posted on.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Pay from</Label>
              <Select value={sourceAccountId} onValueChange={setSourceAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {sourceAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Method (optional)</Label>
              <Input value={method} onChange={(e) => setMethod(e.target.value)} placeholder="e.g. M-Pesa, Bank transfer" />
            </div>
            <div className="space-y-2">
              <Label>Reference (optional)</Label>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
            <Button onClick={reviewPayment} disabled={saving || !sourceAccountId} className="w-full">
              {saving ? "Recording…" : "Record payment"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmingPay}
        title="Post this vendor payment to the ledger?"
        description={`${Number(amount || 0).toFixed(2)} against ${recording?.bill_number ?? recording?.description ?? "this bill"}, dated ${formatDay(paymentDate)}. This posts to the general ledger on that date.`}
        confirmLabel="Record payment"
        busy={saving}
        onConfirm={() => {
          void handleRecordPayment().finally(() => setConfirmingPay(false));
        }}
        onCancel={() => setConfirmingPay(false)}
      />
    </div>
  );
}