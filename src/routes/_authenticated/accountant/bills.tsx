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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { logAudit } from "@/lib/auditLog";
import { getUserCached } from "@/lib/auth-cache";
import { CsvButton } from "@/components/accountant/CsvButton";
import { ConfirmDialog } from "@/components/accountant/ConfirmDialog";
import { errorMessage } from "@/lib/errorMessage";
import { vendorLabel } from "@/lib/pettyCash";
import { kes, loadPnlLines, loadQuoteSections } from "@/lib/projectPnl";
import { matchesInvoiceSearch } from "@/lib/invoiceSearch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Check, ChevronsUpDown, Lock, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/accountant/bills")({
  // ?project=<id> highlights that project's bills (used by notification links).
  validateSearch: (search: Record<string, unknown>): { project?: string } =>
    typeof search.project === "string" && search.project ? { project: search.project } : {},
  component: BillsPage,
});

interface VendorOption {
  id: string;
  name: string;
  is_petty_cash: boolean;
}

interface AccountOption {
  id: string;
  name: string;
  code: string;
}

interface ProjectOption {
  id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
}

interface InvoiceOption {
  id: string;
  invoice_number: string;
  job_number: string | null;
  project_title: string | null;
  site_location: string | null;
  client_name: string | null;
  total: number;
  /** Project the invoice belongs to, through its quotation. Null when it has none. */
  project_id: string | null;
}

const isCostOfSalesCode = (code: string) => /^5\d{3}$/.test(code);
const NO_PROJECT = "__none__";
const NO_LINE = "__none__";
const LABOUR = "__labour__";

interface QuoteLine {
  id: string;
  description: string;
  amount: number;
}

interface BillRecord {
  id: string;
  vendor_id: string;
  project_id: string | null;
  vendor_name?: string;
  description: string;
  bill_number: string | null;
  status: string;
  amount: number;
  bill_date: string;
  expense_account_id: string;
  invoice_number: string | null;
  job_number: string | null;
  vendor_is_petty: boolean;
  payee_name: string | null;
  line_label: string | null;
}

function BillsPage() {
  const { project: highlightProject } = Route.useSearch();
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [expenseAccounts, setExpenseAccounts] = useState<AccountOption[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [approveTarget, setApproveTarget] = useState<BillRecord | null>(null);
  const [approving, setApproving] = useState(false);
  // Synchronous lock so a double click cannot approve (and post) the same bill twice.
  const approveInFlight = useRef(false);

  // Coming from a notification: bring the project's first bill into view once the list is loaded.
  useEffect(() => {
    if (!highlightProject || loading) return;
    document.querySelector('[data-highlight="true"]')?.scrollIntoView({ block: "center" });
  }, [highlightProject, loading, bills]);

  const [vendorId, setVendorId] = useState("");
  const [expenseAccountId, setExpenseAccountId] = useState("");
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [description, setDescription] = useState("");
  const [billNumber, setBillNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [payeePhone, setPayeePhone] = useState("");
  // Quotation line the bill is for: "" (none), LABOUR, or a quotation item id.
  const [lineKey, setLineKey] = useState("");
  const [quoteLines, setQuoteLines] = useState<QuoteLine[]>([]);
  const [quoteLabour, setQuoteLabour] = useState(0);
  const [hasQuote, setHasQuote] = useState(true);
  const [linesLoading, setLinesLoading] = useState(false);
  const [invoices, setInvoices] = useState<InvoiceOption[]>([]);
  const [invoiceId, setInvoiceId] = useState("");
  const [invoicePickerOpen, setInvoicePickerOpen] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");

  useEffect(() => {
    void loadData();
  }, []);

  // The quotation sections of the chosen project. Changing the project clears the chosen section.
  useEffect(() => {
    setLineKey("");
    setQuoteLines([]);
    setQuoteLabour(0);
    setHasQuote(true);
    if (!projectId) return;
    let cancelled = false;
    setLinesLoading(true);
    void (async () => {
      try {
        // Sections come from the database; the labour quote is the Labour row of the P&L lines.
        const [sections, pnlLines] = await Promise.all([loadQuoteSections(projectId), loadPnlLines(projectId)]);
        if (cancelled) return;
        const labour = pnlLines.find((l) => l.line_key === "labour")?.quoted ?? 0;
        setQuoteLines(sections.map((x) => ({ id: x.section_id, description: x.title, amount: x.quoted })));
        setQuoteLabour(labour);
        setHasQuote(sections.length > 0 || labour > 0);
      } catch (error: unknown) {
        if (!cancelled) toast.error(errorMessage(error, "Could not load the quotation sections."));
      } finally {
        if (!cancelled) setLinesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function loadData() {
    setLoading(true);

    const { data: vendorData, error: vendorError } = await supabase
      .from("vendors")
      .select("id,name,is_petty_cash")
      .order("name");

    if (vendorError) {
      toast.error(errorMessage(vendorError, "Could not load vendors."));
    } else {
      // Petty Cash goes first, then everyone else by name.
      const rows = ((vendorData ?? []) as VendorOption[]).map((v) => ({ ...v, is_petty_cash: !!v.is_petty_cash }));
      rows.sort((a, b) => Number(b.is_petty_cash) - Number(a.is_petty_cash));
      setVendors(rows);
    }

    const { data: accountData, error: accountError } = await supabase
      .from("accounts")
      .select("id,name,code")
      .eq("type", "expense")
      .eq("is_active", true)
      .order("code");

    if (accountError) {
      toast.error(accountError.message);
    } else {
      setExpenseAccounts(accountData ?? []);
    }

    // Optional project for the bill. Paged so a long project list is never cut at 1000 rows.
    const projectRows: ProjectOption[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error: projectError } = await supabase
        .from("projects")
        .select("id,job_number,title,location")
        .eq("archived", false)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + 999);
      if (projectError) {
        toast.error(projectError.message);
        break;
      }
      projectRows.push(...((page ?? []) as ProjectOption[]));
      if (!page || page.length < 1000) break;
    }
    setProjects(projectRows);

    // Optional invoice for the bill: live invoices only. Paged so the list is never cut at 1000 rows.
    const invoiceRows: InvoiceOption[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error: invoiceError } = await supabase
        .from("invoices")
        .select(
          "id,invoice_number,total,job_number,project_title,site_location,client_display_name,quotations(project_id)",
        )
        .neq("status", "void")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + 999);
      if (invoiceError) {
        toast.error(errorMessage(invoiceError, "Could not load invoices."));
        break;
      }
      for (const i of page ?? []) {
        const q = i.quotations as unknown as { project_id: string | null } | null;
        invoiceRows.push({
          id: i.id,
          invoice_number: i.invoice_number,
          job_number: i.job_number,
          project_title: i.project_title,
          site_location: i.site_location,
          client_name: i.client_display_name,
          total: Number(i.total) || 0,
          project_id: q?.project_id ?? null,
        });
      }
      if (!page || page.length < 1000) break;
    }
    setInvoices(invoiceRows);

    const { data: billData, error: billError } = await supabase
      .from("bills")
      .select(
        "id,vendor_id,project_id,description,bill_number,status,amount,bill_date,expense_account_id,payee_name,is_quoted_labour,quotation_items(description),vendors(name,is_petty_cash),invoices(invoice_number,job_number)",
      )
      .order("created_at", { ascending: false });

    if (billError) {
      toast.error(errorMessage(billError, "Could not load bills."));
      setLoading(false);
      return;
    }

    const mapped = (billData ?? []).map((b) => ({
      id: b.id,
      vendor_id: b.vendor_id,
      project_id: (b.project_id as string | null) ?? null,
      vendor_name: (b.vendors as unknown as { name: string } | null)?.name ?? "Unknown vendor",
      vendor_is_petty: !!(b.vendors as unknown as { is_petty_cash: boolean } | null)?.is_petty_cash,
      payee_name: (b.payee_name as string | null) ?? null,
      line_label: b.is_quoted_labour
        ? "Labour"
        : ((b.quotation_items as unknown as { description: string } | null)?.description ?? null),
      description: b.description,
      bill_number: b.bill_number,
      status: b.status,
      amount: Number(b.amount) || 0,
      bill_date: b.bill_date,
      expense_account_id: b.expense_account_id,
      invoice_number: (b.invoices as unknown as { invoice_number: string } | null)?.invoice_number ?? null,
      job_number: (b.invoices as unknown as { job_number: string | null } | null)?.job_number ?? null,
    }));

    setBills(mapped);
    setLoading(false);
  }

  function openCreateDialog() {
    setVendorId("");
    setExpenseAccountId("");
    setProjectId("");
    setPayeeName("");
    setPayeePhone("");
    setInvoiceId("");
    setInvoiceSearch("");
    setDescription("");
    setBillNumber("");
    setAmount("");
    setCreating(true);
  }

  async function handleCreateBill() {
    if (!vendorId || !expenseAccountId || !description.trim() || !amount) {
      toast.error("Vendor, expense account, description, and amount are all required.");
      return;
    }
    if (isPettyVendor && !payeeName.trim()) {
      toast.error("Petty cash bill: enter the name of the person being paid.");
      return;
    }

    const amountNum = Number(amount);
    if (Number.isNaN(amountNum) || amountNum <= 0) {
      toast.error("Amount must be a positive number.");
      return;
    }

    setSaving(true);
    try {
      const { data: userData } = await getUserCached();

      const { error } = await supabase.from("bills").insert({
        vendor_id: vendorId,
        expense_account_id: expenseAccountId,
        project_id: projectId || null,
        invoice_id: invoiceId || null,
        quotation_item_id: lineKey && lineKey !== LABOUR ? lineKey : null,
        is_quoted_labour: lineKey === LABOUR,
        payee_name: isPettyVendor ? payeeName.trim() : null,
        payee_phone: isPettyVendor ? payeePhone.trim() || null : null,
        description: description.trim(),
        bill_number: billNumber.trim() || null,
        amount: amountNum,
        status: "draft",
        created_by: userData.user?.id ?? null,
      });

      if (error) {
        throw error;
      }

      toast.success("Bill created as draft.");
      void logAudit("bills", crypto.randomUUID(), "insert", null, {
        vendor_id: vendorId,
        expense_account_id: expenseAccountId,
        project_id: projectId || null,
        invoice_id: invoiceId || null,
        quotation_item_id: lineKey && lineKey !== LABOUR ? lineKey : null,
        is_quoted_labour: lineKey === LABOUR,
        payee_name: isPettyVendor ? payeeName.trim() : null,
        description: description.trim(),
        amount: amountNum,
      });
      setCreating(false);
      await loadData();
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Could not create the bill."));
    } finally {
      setSaving(false);
    }
  }

  async function handleApproveBill() {
    if (!approveTarget || approveInFlight.current) return;
    approveInFlight.current = true;
    setApproving(true);
    try {
      const billId = approveTarget.id;
      // Only a draft can be approved; the status filter makes a repeat submit a no-op instead of a re-post.
      const { data, error } = await supabase
        .from("bills")
        .update({ status: "approved" })
        .eq("id", billId)
        .eq("status", "draft")
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("This bill is no longer a draft.");

      toast.success("Bill approved and posted to the ledger.");
      void logAudit("bills", billId, "update", { status: "draft" }, { status: "approved" });
      setApproveTarget(null);
      await loadData();
    } catch (error: unknown) {
      toast.error(errorMessage(error, "Could not approve the bill."));
      setApproveTarget(null);
      await loadData();
    } finally {
      approveInFlight.current = false;
      setApproving(false);
    }
  }

  const isPettyVendor = vendors.find((v) => v.id === vendorId)?.is_petty_cash === true;
  const selectedInvoice = invoices.find((i) => i.id === invoiceId) ?? null;
  const lockedProject = selectedInvoice
    ? projects.find((p) => p.id === selectedInvoice.project_id)
    : undefined;
  const projectLabel = (p: ProjectOption) =>
    [p.job_number, p.title, p.location].filter(Boolean).join(" · ") || "Untitled project";

  function chooseInvoice(inv: InvoiceOption | null) {
    setInvoiceId(inv?.id ?? "");
    // The database fills the project from the invoice; mirror it here so the form shows it locked.
    if (inv?.project_id) setProjectId(inv.project_id);
    // Clearing the invoice releases the project it had set, so nothing stays selected unnoticed.
    else if (!inv && selectedInvoice?.project_id === projectId) setProjectId("");
    setInvoicePickerOpen(false);
    setInvoiceSearch("");
  }

  return (
    <div className="fade-in flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">Bills</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Record vendor bills. A draft bill does not affect the ledger — only approving it does.
          </p>
        </div>
        <Button onClick={openCreateDialog}>New bill</Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>All bills</CardTitle>
            <CsvButton
              name="bills"
              headers={["Vendor", "Description", "Bill number", "Status", "Bill date", "Amount", "Invoice", "Job number"]}
              rows={bills.map((b) => [
                vendorLabel(b.vendor_name, b.vendor_is_petty, b.payee_name),
                b.description,
                b.bill_number,
                b.status,
                b.bill_date,
                b.amount,
                b.invoice_number,
                b.job_number,
              ])}
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading…</div>
          ) : bills.length === 0 ? (
            <div className="text-sm text-muted-foreground">No bills recorded yet.</div>
          ) : (
            <div className="space-y-2">
              {bills.map((bill) => (
                <div
                  key={bill.id}
                  data-highlight={highlightProject && bill.project_id === highlightProject ? "true" : undefined}
                  className={`flex items-center justify-between rounded-lg border p-4 ${
                    highlightProject && bill.project_id === highlightProject ? "border-primary bg-primary/5 ring-2 ring-primary/40" : ""
                  }`}
                >
                  <div>
                    <div className="font-medium">
                      {vendorLabel(bill.vendor_name, bill.vendor_is_petty, bill.payee_name)} — {bill.description}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {bill.status} • Amount: {bill.amount.toFixed(2)} • {new Date(bill.bill_date).toLocaleDateString()}
                      {bill.bill_number ? ` • Ref: ${bill.bill_number}` : ""}
                      {bill.line_label ? ` • Section: ${bill.line_label}` : ""}
                      {bill.invoice_number
                        ? ` • Invoice: ${bill.invoice_number}${bill.job_number ? ` (${bill.job_number})` : ""}`
                        : ""}
                    </div>
                  </div>
                  {bill.status === "draft" ? (
                    <Button variant="outline" onClick={() => setApproveTarget(bill)}>
                      Approve bill
                    </Button>
                  ) : (
                    <span className="text-sm capitalize text-muted-foreground">{bill.status}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={approveTarget !== null}
        title="Approve bill and post to the ledger?"
        description={`${approveTarget ? vendorLabel(approveTarget.vendor_name, approveTarget.vendor_is_petty, approveTarget.payee_name) : ""} - ${approveTarget?.description ?? ""} for ${Number(approveTarget?.amount ?? 0).toFixed(2)} will be posted to the general ledger (expense and Accounts Payable).`}
        confirmLabel="Approve and post"
        busy={approving}
        onConfirm={() => void handleApproveBill()}
        onCancel={() => setApproveTarget(null)}
      />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New bill</DialogTitle>
            <DialogDescription>
              A bill records money owed to a vendor. It won't affect the ledger until approved.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Vendor</Label>
              <Select value={vendorId} onValueChange={setVendorId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose vendor" />
                </SelectTrigger>
                <SelectContent>
                  {vendors.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.name}
                      {v.is_petty_cash && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-800">
                          Petty cash
                        </span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isPettyVendor && (
              <div className="grid gap-4 sm:grid-cols-2" data-testid="petty-payee">
                <div className="space-y-2">
                  <Label htmlFor="payeeName">Paid to (name)</Label>
                  <Input
                    id="payeeName"
                    value={payeeName}
                    onChange={(e) => setPayeeName(e.target.value)}
                    placeholder="Person being paid"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="payeePhone">Phone (optional)</Label>
                  <Input
                    id="payeePhone"
                    type="tel"
                    value={payeePhone}
                    onChange={(e) => setPayeePhone(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Expense account</Label>
              <Select value={expenseAccountId} onValueChange={setExpenseAccountId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose expense category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>Cost of sales (5000s)</SelectLabel>
                    {expenseAccounts
                      .filter((a) => isCostOfSalesCode(a.code))
                      .map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                  <SelectGroup>
                    <SelectLabel>Expenses (6000s)</SelectLabel>
                    {expenseAccounts
                      .filter((a) => !isCostOfSalesCode(a.code))
                      .map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Invoice (optional)</Label>
              <div className="flex gap-2">
                <Popover open={invoicePickerOpen} onOpenChange={setInvoicePickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={invoicePickerOpen}
                      className="w-full min-w-0 justify-between font-normal"
                    >
                      <span className="truncate">
                        {selectedInvoice
                          ? `${selectedInvoice.invoice_number}${selectedInvoice.job_number ? ` · ${selectedInvoice.job_number}` : ""}${selectedInvoice.project_title ? ` · ${selectedInvoice.project_title}` : ""}`
                          : "No invoice"}
                      </span>
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command shouldFilter={false}>
                      <CommandInput
                        value={invoiceSearch}
                        onValueChange={setInvoiceSearch}
                        placeholder="Search invoice no., job no., project, client…"
                      />
                      <CommandList>
                        <CommandEmpty>No matching invoice.</CommandEmpty>
                        {invoices
                          .filter((i) => matchesInvoiceSearch(i, invoiceSearch))
                          .slice(0, 100)
                          .map((i) => (
                            <CommandItem
                              key={i.id}
                              value={i.id}
                              onSelect={() => chooseInvoice(i)}
                              className="items-start"
                            >
                              <Check
                                className={`mr-2 mt-0.5 h-4 w-4 shrink-0 ${i.id === invoiceId ? "opacity-100" : "opacity-0"}`}
                              />
                              <div className="min-w-0">
                                <div className="font-medium">
                                  {i.invoice_number}
                                  {i.job_number ? ` · ${i.job_number}` : ""}
                                </div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {[i.project_title, i.client_name].filter(Boolean).join(" · ") ||
                                    "No project details"}
                                </div>
                              </div>
                            </CommandItem>
                          ))}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                {invoiceId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Clear invoice"
                    onClick={() => chooseInvoice(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
              {selectedInvoice && !selectedInvoice.project_id && (
                <p role="status" className="text-sm text-red-700">
                  This invoice is not linked to a project, so a bill cannot be tied to it.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                Project (optional)
                {selectedInvoice && (
                  <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Locked by invoice" />
                )}
              </Label>
              {selectedInvoice ? (
                <div className="rounded-md border bg-muted/50 px-3 py-2 text-sm" data-testid="locked-project">
                  {lockedProject
                    ? projectLabel(lockedProject)
                    : [selectedInvoice.job_number, selectedInvoice.project_title].filter(Boolean).join(" · ") ||
                      "Project from the invoice"}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Set by the invoice. Clear the invoice to choose a different project.
                  </p>
                </div>
              ) : (
              <Select
                value={projectId || NO_PROJECT}
                onValueChange={(v) => setProjectId(v === NO_PROJECT ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="No project" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PROJECT}>No project</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {[p.job_number, p.title, p.location].filter(Boolean).join(" · ") ||
                        "Untitled project"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
              {projectId &&
                expenseAccountId &&
                !isCostOfSalesCode(
                  expenseAccounts.find((a) => a.id === expenseAccountId)?.code ?? "",
                ) && (
                  <p
                    role="status"
                    className="rounded-md border border-yellow-300 bg-yellow-50 p-2 text-sm text-yellow-800"
                  >
                    This bill will not count as project cost of sales. Choose a 5000-series
                    account.
                  </p>
                )}
            </div>

            {projectId && (
              <div className="space-y-2" data-testid="quote-line">
                <Label>Quotation section (optional)</Label>
                <Select
                  value={lineKey || NO_LINE}
                  onValueChange={(v) => setLineKey(v === NO_LINE ? "" : v)}
                  disabled={linesLoading}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={linesLoading ? "Loading…" : "No quotation section"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_LINE}>No quotation section</SelectItem>
                    {quoteLines.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.description} — quoted KES {kes(l.amount)}
                      </SelectItem>
                    ))}
                    {hasQuote && (
                      <SelectItem value={LABOUR}>
                        Labour{quoteLabour > 0 ? ` — quoted KES ${kes(quoteLabour)}` : ""}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
                {!linesLoading && !hasQuote && (
                  <p className="text-xs text-muted-foreground">This project has no quotation to tie the bill to.</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Parts delivery for Manhole Repair job"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="billNumber">Bill/reference number (optional)</Label>
              <Input id="billNumber" value={billNumber} onChange={(e) => setBillNumber(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="amount">Amount</Label>
              <Input
                id="amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>

            <Button
              onClick={handleCreateBill}
              disabled={saving || (!!selectedInvoice && !selectedInvoice.project_id)}
              className="w-full"
            >
              {saving ? "Creating…" : "Create as draft"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}