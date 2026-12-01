import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { generateQuotationPdf } from "@/lib/pdf";
import { SERVICES, BANK_DETAILS } from "@/lib/services";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errorMessage";
import { saveQuotationItems, withLineIds } from "@/lib/quotationItems";
import { ArrowLeft, Plus, Trash2, Save, FileDown, Send } from "lucide-react";
import { getUserCached } from "@/lib/auth-cache";
import RejectedNotice from "@/components/RejectedNotice";
import { isRejectedProject, ON_HOLD_NOTICE } from "@/lib/projectState";
import OnHoldNotice from "@/components/OnHoldNotice";

export const Route = createFileRoute("/_authenticated/mini-admin/Engineer/$projectId/quotation")({
  component: QuotationPage,
});

interface Item {
  id?: string;
  type: "item" | "subtitle";
  description: string;
  unit: string;
  qty: number;
  unit_cost: number;
  amount: number;
  actual_cost?: number | null;
}

type QuotationStatus = "draft" | "pending_engineer" | "sent_to_client";

function QuotationPage() {
  const [vatRate, setVatRate] = useState(16); // Default 16%
  const { projectId } = Route.useParams();
  const [projectTitle, setProjectTitle] = useState("");
  const [projectLocation, setProjectLocation] = useState("");
  const [projectService, setProjectService] = useState("");

  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [quoteNo, setQuoteNo] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [billTo, setBillTo] = useState("");
  const [recipient, setRecipient] = useState("");
  const [forText, setForText] = useState("");
  const [authorisedBy, setAuthorisedBy] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>([
    { type: "subtitle", description: "Subtitle", unit: "", qty: 0, unit_cost: 0, amount: 0 },
    { type: "item", description: "", unit: "pcs", qty: 1, unit_cost: 0, amount: 0 },
  ]);
  const [labour, setLabour] = useState(0);
  const [status, setStatus] = useState<string>("draft");
  const [saving, setSaving] = useState(false);
  // Saving with lines that never loaded would delete the stored ones.
  const [itemsLoadFailed, setItemsLoadFailed] = useState(false);
  const [projectStatus, setProjectStatus] = useState<string | null>(null);
  const [projectOnHold, setProjectOnHold] = useState(false);
  const [projectHoldReason, setProjectHoldReason] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: p } = await supabase
      .from("projects")
      .select("title,location,service,status,on_hold,on_hold_reason")
      .eq("id", projectId)
      .maybeSingle();
    if (p) {
      setProjectTitle(p.title);
      setProjectLocation(p.location ?? "");
      setProjectService(p.service);
      setProjectStatus(p.status ?? null);
      setProjectOnHold((p as any).on_hold === true);
      setProjectHoldReason((p as any).on_hold_reason ?? null);
    }
    const { data: settings } = await supabase
      .from("company_settings")
      .select("vat_rate")
      .eq("id", true)
      .maybeSingle();
    const defaultVatRate = Number(settings?.vat_rate ?? 16);

    const { data: q } = await supabase
      .from("quotations")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .maybeSingle();
    if (q) {
      setQuoteId(q.id);
      setStatus(q.status);
      setNotes(q.notes ?? "");
      setLabour(Number(q.labour ?? 0));
      setVatRate(Number(q.vat_rate ?? defaultVatRate));
      setQuoteNo(q.quote_no ?? "");
      const meta = (q.meta ?? {}) as {
        bill_to?: string;
        recipient?: string;
        for_text?: string;
        authorised_by?: string;
        date?: string;
      };
      setBillTo(meta.bill_to ?? "");
      setRecipient(meta.recipient ?? "");
      setForText(meta.for_text ?? "");
      setAuthorisedBy(meta.authorised_by ?? "");
      if (meta.date) setDate(meta.date);
      const { data: it, error: itemsError } = await supabase
        .from("quotation_items")
        .select("*")
        .eq("quotation_id", q.id)
        .order("sort_order");
      setItemsLoadFailed(!!itemsError);
      if (itemsError) toast.error("Could not load the quotation lines. Reload before saving.");
      const rows = (it ?? []) as Array<{
        id: string;
        type?: "item" | "subtitle";
        description: string;
        unit: string | null;
        qty: number;
        unit_cost: number;
        amount: number;
        actual_cost: number | null;
      }>;
      if (rows.length)
        setItems(
          rows.map((r) => ({
            id: r.id,
            type: r.type ?? "item",
            description: r.description,
            unit: r.unit ?? "",
            qty: Number(r.qty),
            unit_cost: Number(r.unit_cost),
            amount: Number(r.amount),
            actual_cost: r.actual_cost == null ? null : Number(r.actual_cost),
          })),
        );
    } else {
      setQuoteNo(`Q-${Date.now().toString().slice(-6)}`);
      setVatRate(defaultVatRate);
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  function update(i: number, patch: Partial<Item>) {
    setItems((arr) =>
      arr.map((it, idx) => {
        if (idx !== i) return it;
        const next = { ...it, ...patch };
        if (next.type === "subtitle") {
          next.qty = 0;
          next.unit = "";
          next.unit_cost = 0;
          next.amount = 0;
          return next;
        }
        next.amount = Number(next.qty) * Number(next.unit_cost) || 0;
        return next;
      }),
    );
  }

  const subtotal = items.reduce((sum, item) => {
    if (item.type === "subtitle") return sum;

    return sum + Number(item.amount || 0);
  }, 0);

  const labourAmount = Number(labour || 0);

  const vatableAmount = subtotal + labourAmount;

  const vatAmount = vatableAmount * (vatRate / 100);

  const grandTotal = vatableAmount + vatAmount;

  async function save(newStatus?: "draft" | "sent") {
    if (projectOnHold) {
      toast.error(ON_HOLD_NOTICE);
      return;
    }
    if (isRejectedProject(projectStatus)) {
      toast.error("This project was rejected and is closed.");
      return;
    }
    if (itemsLoadFailed) {
      toast.error("Could not load the quotation lines. Reload before saving.");
      return;
    }
    setSaving(true);
    try {
      const { data: u } = await getUserCached();
      if (!u.user) throw new Error("Not signed in");
      const meta = {
        bill_to: billTo,
        recipient,
        for_text: forText,
        authorised_by: authorisedBy,
        date,
      };
      const payload = {
        project_id: projectId,
        engineer_id: u.user.id,
        vat_rate: vatRate,
        notes,
        subtotal,
        vat_amount: vatAmount,
        grand_total: grandTotal,
        labour: Number(labour || 0),
        quote_no: quoteNo,
        meta,
        status: (newStatus ?? status) as "draft",
      };
      const lines = withLineIds(items);
      setItems(lines);
      let qid = quoteId;
      if (qid) {
        // Lines first: if a removal is refused, the quotation totals stay as they were.
        await saveQuotationItems(qid, lines);
        const { error } = await supabase.from("quotations").update(payload).eq("id", qid);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("quotations")
          .insert(payload)
          .select("id")
          .single();
        if (error) throw error;
        qid = data.id as string;
        setQuoteId(qid);
        await saveQuotationItems(qid, lines);
      }
      const prevStatus = status;
      if (newStatus) setStatus(newStatus);
      if (newStatus === "sent") {
        const { error: projectError } = await supabase
          .from("projects")
          .update({ status: "quoted" as const })
          .eq("id", projectId);
        if (projectError) {
          // Do not leave the quotation marked as sent when the project could not move on.
          await supabase.from("quotations").update({ status: prevStatus }).eq("id", qid!);
          setStatus(prevStatus);
          throw projectError;
        }
      }
      toast.success(newStatus === "sent" ? "Quotation sent to client" : "Saved");
    } catch (e) {
      toast.error(errorMessage(e, "Save failed"));
    } finally {
      setSaving(false);
    }
  }

  async function exportPdf() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      await generateQuotationPdf(doc, {
        projectTitle,
        service: SERVICES.find((s) => s.key === projectService)?.label ?? projectService,
        location: projectLocation,
        billTo,
        quoteNo,
        date,
        to: recipient,
        forText,
        items: items.map((i) => ({
          type: i.type,
          description: i.description,
          unit: i.unit,
          qty: i.qty,
          unit_cost: i.unit_cost,
          amount: i.amount,
        })),
        labour: Number(labour || 0),
        subtotal,
        vatAmount,
        vatRate,
        grandTotal,
        authorisedBy,
        notes,
      });
      doc.save(`Quotation-${(quoteNo || "draft").replace(/\W+/g, "_")}.pdf`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to generate PDF");
    }
  }

  if (isRejectedProject(projectStatus)) {
    return (
      <div className="fade-in pb-24">
        <Link
          to="/mini-admin/Engineer/$projectId"
          params={{ projectId }}
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Back to project
        </Link>
        <RejectedNotice className="mt-4" />
      </div>
    );
  }

  return (
    <div className="fade-in pb-24">
      <Link
        to="/mini-admin/Engineer/$projectId"
        params={{ projectId }}
        className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4 mr-1" />
        Back to project
      </Link>
      <h1 className="font-display text-[1.75rem] font-bold leading-tight mt-3">Quotation</h1>
      <p className="mt-1 text-sm text-muted-foreground">Project: {projectTitle}</p>
      {projectOnHold && <OnHoldNotice reason={projectHoldReason} className="mt-4" />}

      <section className="mt-5 grid md:grid-cols-2 gap-4">
        <div>
          <Label>Bill To</Label>
          <Input
            value={billTo}
            onChange={(e) => setBillTo(e.target.value)}
            placeholder="Client / company name"
          />
        </div>
        <div>
          <Label>Quotation No</Label>
          <Input value={quoteNo} onChange={(e) => setQuoteNo(e.target.value)} />
        </div>
        <div>
          <Label>Date</Label>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div>
          <Label>To (recipient)</Label>
          <Input
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="Recipient name / contact"
          />
        </div>
        <div className="md:col-span-2">
          <Label>For (scope / purpose)</Label>
          <Input
            value={forText}
            onChange={(e) => setForText(e.target.value)}
            placeholder="Short scope description"
          />
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Line Items</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setItems((a) => [
                ...a,
                { type: "item", description: "", unit: "pcs", qty: 1, unit_cost: 0, amount: 0 },
              ])
            }
          >
            <Plus className="h-4 w-4 mr-1" />
            Add row
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setItems((a) => [
                ...a,
                {
                  type: "subtitle",
                  description: "",
                  unit: "",
                  qty: 0,
                  unit_cost: 0,
                  amount: 0,
                },
              ])
            }
          >
            <Plus className="h-4 w-4 mr-1" />
            Add Subtitle
          </Button>
        </div>
        <div className="mt-3 overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left">
              <tr>
                <th className="p-2">Description / Detail</th>
                <th className="p-2 w-20">Unit</th>
                <th className="p-2 w-20 text-right">Quantity</th>
                <th className="p-2 w-28 text-right">Unit Cost</th>
                <th className="p-2 w-28 text-right">Amount (KES)</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => {
                if (it.type === "subtitle") {
                  return (
                    <tr key={i} className="bg-gray-100">
                      <td colSpan={6} className="p-2">
                        <div className="flex items-center gap-2">
                          <Input
                            value={it.description}
                            placeholder="Subtitle"
                            onChange={(e) =>
                              update(i, {
                                description: e.target.value,
                              })
                            }
                            className="font-bold flex-1"
                          />

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setItems((a) => a.filter((_, j) => j !== i))}
                          >
                            <Trash2 className="h-4 w-4 text-black-500" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={i} className="border-t">
                    <td className="p-1">
                      <Input
                        value={it.description}
                        onChange={(e) => update(i, { description: e.target.value })}
                        placeholder="Item"
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        value={it.unit}
                        onChange={(e) => update(i, { unit: e.target.value })}
                        placeholder="pcs / m / hr"
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        type="number"
                        value={it.qty}
                        onChange={(e) => update(i, { qty: Number(e.target.value) })}
                        className="text-right"
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        type="number"
                        step="0.01"
                        value={it.unit_cost}
                        onChange={(e) => update(i, { unit_cost: Number(e.target.value) })}
                        className="text-right"
                      />
                    </td>
                    <td className="p-2 text-right tabular-nums">{it.amount.toFixed(2)}</td>
                    <td className="p-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setItems((a) => a.filter((_, j) => j !== i))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-5 grid md:grid-cols-2 gap-4">
        <div>
          <Label>Notes</Label>
          <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="mt-4">
            <Label>Authorised By</Label>
            <Input
              value={authorisedBy}
              onChange={(e) => setAuthorisedBy(e.target.value)}
              placeholder="Approver name"
            />
          </div>
        </div>
        <div className="rounded-lg border bg-surface p-4 self-start space-y-3">
          <div className="flex items-center gap-2">
            <Label className="flex-1">Labour (KES)</Label>
            <Input
              type="number"
              step="0.01"
              value={labour}
              onChange={(e) => setLabour(Number(e.target.value))}
              className="w-32 text-right"
            />
          </div>

          <div className="flex items-center gap-2">
            <Label className="flex-1">VAT (%)</Label>
            <Input
              type="number"
              step="0.01"
              value={vatRate}
              onChange={(e) => setVatRate(Number(e.target.value))}
              className="w-32 text-right"
            />
          </div>

          <div className="flex justify-between text-sm">
            <span>Sub-total</span>
            <strong>{subtotal.toFixed(2)}</strong>
          </div>

          <div className="flex justify-between text-sm">
            <span>Labour</span>
            <strong>{labourAmount.toFixed(2)}</strong>
          </div>

          <div className="flex justify-between text-sm">
            <span>VAT ({vatRate}%)</span>
            <strong>{vatAmount.toFixed(2)}</strong>
          </div>

          <hr />

          <div className="flex justify-between text-base font-semibold">
            <span>Grand Total (KES)</span>
            <strong>{grandTotal.toFixed(2)}</strong>
          </div>

          <div className="text-sm text-muted-foreground capitalize">Status: {status}</div>
        </div>
      </section>

      <section className="mt-5 rounded-lg border bg-card p-5">
        <h3 className="font-medium">Payment Details</h3>
        <div className="mt-4 grid gap-5 md:grid-cols-2 text-sm">
          <div className="rounded-md border bg-surface p-4">
            <h4 className="mb-3 font-medium text-foreground">Paybill Payments</h4>
            <div className="space-y-2">
              <div>
                <span className="text-muted-foreground">Paybill Number:</span>{" "}
                <strong>{BANK_DETAILS.paybill_number}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Account Number:</span>{" "}
                <strong>{BANK_DETAILS.paybill_account_number}</strong>
              </div>
            </div>
          </div>

          <div className="rounded-md border bg-surface p-4">
            <h4 className="mb-3 font-medium text-foreground">Bank Payments</h4>
            <div className="space-y-2">
              <div>
                <span className="text-muted-foreground">Bank Name:</span>{" "}
                <strong>{BANK_DETAILS.bank}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Branch:</span>{" "}
                <strong>{BANK_DETAILS.branch}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Account Name:</span>{" "}
                <strong>{BANK_DETAILS.account_name}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Account No.:</span>{" "}
                <strong>{BANK_DETAILS.account_number}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Bank Code:</span>{" "}
                <strong>{BANK_DETAILS.bank_code}</strong>
              </div>
              <div>
                <span className="text-muted-foreground">Swift Code:</span>{" "}
                <strong>{BANK_DETAILS.swift_code}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={exportPdf}>
          <FileDown className="h-4 w-4 mr-1" />
          Export PDF
        </Button>
        <Button
          variant="outline"
          disabled={saving || projectOnHold}
          title={projectOnHold ? ON_HOLD_NOTICE : undefined}
          onClick={() => save()}
        >
          <Save className="h-4 w-4 mr-1" />
          Save draft
        </Button>
        <Button
          disabled={saving || projectOnHold}
          title={projectOnHold ? ON_HOLD_NOTICE : undefined}
          onClick={() => save("sent")}
        >
          <Send className="h-4 w-4 mr-1" />
          Send to client
        </Button>
      </div>
    </div>
  );
}
