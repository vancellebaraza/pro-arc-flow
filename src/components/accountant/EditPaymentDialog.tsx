import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import { nairobiToday } from "@/lib/generalLedger";

export interface EditableAllocation {
  invoice_id: string;
  invoice_number: string;
  job_number: string | null;
  project_title: string | null;
  site_location: string | null;
  /** Amount this payment currently applies to the invoice. */
  amount_applied: number;
  /** Invoice total minus every other live payment (this one excluded). */
  balance_excluding_this: number;
}

export interface EditablePayment {
  id: string;
  amount: number;
  method: string | null;
  received_date: string;
  reference: string | null;
  deposit_account_id: string | null;
  allocations: EditableAllocation[];
}

interface DepositAccount {
  id: string;
  code: string;
  name: string;
}

interface Props {
  payment: EditablePayment | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const money = (n: number) => round2(n).toFixed(2);
const fmtDate = (d: string) => {
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString();
};

export function EditPaymentDialog({ payment, onClose, onDone }: Props) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [date, setDate] = useState("");
  const [reference, setReference] = useState("");
  const [accountId, setAccountId] = useState("");
  const [allocs, setAllocs] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [accounts, setAccounts] = useState<DepositAccount[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  // Synchronous lock: two fast clicks must not both reach the database.
  const inFlight = useRef(false);

  useEffect(() => {
    if (!payment) return;
    setAmount(money(payment.amount));
    setMethod(payment.method ?? "");
    setDate(payment.received_date ?? "");
    setReference(payment.reference ?? "");
    setAccountId(payment.deposit_account_id ?? "");
    setAllocs(
      Object.fromEntries(payment.allocations.map((a) => [a.invoice_id, money(a.amount_applied)])),
    );
    setReason("");
    setConfirming(false);
    void (async () => {
      const { data } = await supabase
        .from("accounts")
        .select("id,code,name")
        .eq("type", "asset")
        .like("code", "10%")
        .eq("is_active", true)
        .order("code");
      const list: DepositAccount[] = [...(data ?? [])];
      // The payment's current account may be inactive or outside the usual list; keep it selectable.
      if (payment.deposit_account_id && !list.some((a) => a.id === payment.deposit_account_id)) {
        const { data: current } = await supabase
          .from("accounts")
          .select("id,code,name")
          .eq("id", payment.deposit_account_id)
          .maybeSingle();
        if (current) list.push(current);
      }
      setAccounts(list);
    })();
  }, [payment]);

  if (!payment) return null;
  const single = payment.allocations.length === 1;
  const amt = Number(amount);
  const amountValid = amount.trim() !== "" && !Number.isNaN(amt) && amt > 0;

  const allocAmount = (a: EditableAllocation) =>
    single
      ? amountValid
        ? round2(amt)
        : NaN
      : round2(Number(allocs[a.invoice_id] ?? ""));
  const allocSum = payment.allocations.reduce((s, a) => s + (allocAmount(a) || 0), 0);
  const difference = amountValid ? round2(amt - allocSum) : NaN;

  const allocProblem = payment.allocations.some((a) => {
    const v = allocAmount(a);
    return Number.isNaN(v) || v < 0 || v > a.balance_excluding_this + 0.01;
  });
  const accountLabel = (id: string | null) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} — ${a.name}` : "—";
  };

  const changed =
    (amountValid && round2(amt) !== round2(payment.amount)) ||
    date !== payment.received_date ||
    method.trim() !== (payment.method ?? "") ||
    reference.trim() !== (payment.reference ?? "") ||
    accountId !== (payment.deposit_account_id ?? "") ||
    payment.allocations.some((a) => allocAmount(a) !== round2(a.amount_applied));

  // No future payment dates (Nairobi calendar). A date already saved on the payment is left alone,
  // so an older row is not locked out of other corrections.
  const today = nairobiToday();
  const dateInFuture = date > today && date !== payment.received_date;

  const reasonOk = reason.trim().length > 0;
  const balanced = payment.allocations.length === 0 || difference === 0;
  const canSave =
    amountValid &&
    !!date &&
    !dateInFuture &&
    !!accountId &&
    !allocProblem &&
    balanced &&
    reasonOk &&
    changed;

  async function save() {
    if (!payment || inFlight.current || !canSave) return;
    if (date > nairobiToday() && date !== payment.received_date) {
      toast.error("The payment date cannot be in the future.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      const { error } = await (
        supabase as unknown as {
          rpc: (
            fn: "edit_payment",
            args: Record<string, unknown>,
          ) => PromiseLike<{ error: { message: string } | null }>;
        }
      ).rpc("edit_payment", {
        p_payment_id: payment.id,
        p_amount: round2(amt),
        p_method: method.trim() || null,
        p_received_date: date,
        p_reference: reference.trim() || null,
        p_deposit_account_id: accountId || null,
        p_allocations: payment.allocations.map((a) => ({
          invoice_id: a.invoice_id,
          amount: allocAmount(a),
        })),
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      toast.success("Payment corrected. The original was reversed and a new one recorded.");
      setConfirming(false);
      onClose();
      await onDone();
    } catch (e: unknown) {
      toast.error(errorMessage(e, "Could not save the correction."));
      setConfirming(false);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const diffRow = (key: string, label: string, oldV: string, newV: string) => (
    <div
      key={key}
      className="grid grid-cols-[5.5rem_1fr_1fr] gap-2 border-b py-2 text-sm last:border-b-0"
    >
      <div className="min-w-0 break-words text-muted-foreground">{label}</div>
      <div className="min-w-0 break-words">{oldV || "—"}</div>
      <div
        className={`min-w-0 break-words ${oldV !== newV ? "font-medium" : "text-muted-foreground"}`}
      >
        {newV || "—"}
      </div>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        {confirming ? (
          <>
            <DialogHeader>
              <DialogTitle>Confirm the correction</DialogTitle>
              <DialogDescription>
                Check the old and new values. This posts to the ledger immediately.
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-lg border px-3">
              <div className="grid grid-cols-[5.5rem_1fr_1fr] gap-2 border-b py-2 text-xs font-medium uppercase text-muted-foreground">
                <div />
                <div>Old</div>
                <div>New</div>
              </div>
              {diffRow("amount", "Amount", money(payment.amount), money(amt))}
              {diffRow("date", "Date", fmtDate(payment.received_date), fmtDate(date))}
              {diffRow("method", "Method", payment.method ?? "", method.trim())}
              {diffRow("reference", "Reference", payment.reference ?? "", reference.trim())}
              {diffRow(
                "account",
                "Account",
                accountLabel(payment.deposit_account_id),
                accountLabel(accountId),
              )}
              {payment.allocations.map((a) =>
                diffRow(
                  a.invoice_id,
                  a.invoice_number,
                  money(a.amount_applied),
                  money(allocAmount(a)),
                ),
              )}
            </div>
            <p className="break-words text-sm">
              <span className="text-muted-foreground">Reason: </span>
              {reason.trim()}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" disabled={saving} onClick={() => setConfirming(false)}>
                Back
              </Button>
              <Button disabled={saving} onClick={() => void save()}>
                {saving ? "Saving…" : "Confirm and save"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Edit payment</DialogTitle>
              <DialogDescription>
                The original payment will be reversed and a corrected one recorded. Both stay in
                the audit log.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Amount</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Received date</Label>
                  <Input
                    type="date"
                    max={today}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                  {dateInFuture && (
                    <p className="text-xs text-destructive">
                      The payment date cannot be in the future.
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Method</Label>
                  <Input
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    placeholder="e.g. M-Pesa, Bank transfer"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Reference</Label>
                  <Input value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Deposited to</Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Applied to</Label>
                {payment.allocations.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    This payment is not applied to any invoice.
                  </p>
                )}
                {payment.allocations.map((a) => {
                  const v = allocAmount(a);
                  const over = !Number.isNaN(v) && v > a.balance_excluding_this + 0.01;
                  return (
                    <div key={a.invoice_id} className="space-y-2 rounded-lg border p-3">
                      <div className="min-w-0 break-words">
                        <div className="font-medium">{a.invoice_number}</div>
                        {(a.job_number || a.project_title) && (
                          <div className="text-sm">
                            {[a.job_number, a.project_title].filter(Boolean).join(" · ")}
                          </div>
                        )}
                        {a.site_location && (
                          <div className="text-xs text-muted-foreground">{a.site_location}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="w-36 space-y-1">
                          <Label className="text-xs">Amount applied</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={single}
                            value={
                              single ? (amountValid ? money(amt) : "") : (allocs[a.invoice_id] ?? "")
                            }
                            onChange={(e) =>
                              setAllocs((prev) => ({ ...prev, [a.invoice_id]: e.target.value }))
                            }
                          />
                        </div>
                        <div className="text-sm text-muted-foreground">
                          Balance without this payment: {money(a.balance_excluding_this)}
                        </div>
                      </div>
                      {over && (
                        <p className="text-sm text-red-600">
                          More than the invoice balance ({money(a.balance_excluding_this)}).
                        </p>
                      )}
                    </div>
                  );
                })}
                {payment.allocations.length > 1 && (
                  <p
                    className={`text-sm ${difference === 0 ? "text-muted-foreground" : "font-medium text-red-600"}`}
                    aria-live="polite"
                  >
                    {Number.isNaN(difference)
                      ? "Enter a valid payment amount."
                      : difference === 0
                        ? "Amounts add up to the payment."
                        : `Difference: ${money(difference)} — the invoice amounts must add up to the payment amount.`}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-payment-reason">Reason for the change (required)</Label>
                <Textarea
                  id="edit-payment-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Amount was typed wrongly"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" disabled={saving} onClick={onClose}>
                  Cancel
                </Button>
                <Button disabled={!canSave || saving} onClick={() => setConfirming(true)}>
                  Review changes
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
