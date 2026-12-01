import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState, useCallback, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ChevronDown, ChevronRight, Pencil, Plus, Search, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { logAudit } from "@/lib/auditLog";
import { ConfirmDialog } from "@/components/accountant/ConfirmDialog";
import { CsvButton } from "@/components/accountant/CsvButton";
import { useMyRoles } from "@/lib/auth";
import { JournalLinkFields } from "@/components/accountant/JournalLinkFields";
import { loadLinkOptions, projectLabel, type LinkOptions } from "@/lib/journalLinks";

// Reversals carry this prefix plus the original entry id in `reference`, which is the only link the
// create_manual_journal_entry RPC lets us store (it forces source_id to null).
const REVERSAL_PREFIX = "REV:";
// edit_manual_journal_entry writes this marker into the description of the reversal it posts,
// which is how an edited entry is told apart from one reversed with the Reverse button.
const EDIT_MARKER = "(edited: ";

export const Route = createFileRoute("/_authenticated/accountant/journal")({
  component: JournalPage,
});

interface JournalLine {
  id: string;
  account_id: string;
  debit: number;
  credit: number;
  memo: string | null;
}

interface JournalEntry {
  id: string;
  entry_date: string;
  description: string;
  reference: string | null;
  source_type: string | null;
  status: string;
  project_id: string | null;
  invoice_id: string | null;
  lines: JournalLine[];
}

interface Account {
  id: string;
  code: string;
  name: string;
}

interface DraftLine {
  account_id: string;
  debit: string;
  credit: string;
  memo: string;
}

function emptyLine(): DraftLine {
  return { account_id: "", debit: "", credit: "", memo: "" };
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function JournalPage() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountMap, setAccountMap] = useState<Map<string, Account>>(new Map());
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [entryDate, setEntryDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine(), emptyLine()]);
  // Empty string = not tied to a project / invoice.
  const [projectId, setProjectId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [linkOptions, setLinkOptions] = useState<LinkOptions>({ projects: [], invoices: [] });

  const queryClient = useQueryClient();
  const { roles } = useMyRoles();
  const canEdit = roles.includes("admin") || roles.includes("accountant");
  // When set, the entry dialog edits this entry instead of creating a new one.
  const [editTarget, setEditTarget] = useState<JournalEntry | null>(null);
  const [editReason, setEditReason] = useState("");
  const [confirmingEdit, setConfirmingEdit] = useState(false);
  const [openingEditId, setOpeningEditId] = useState<string | null>(null);
  // Synchronous lock against double submit (state updates are async).
  const editInFlight = useRef(false);

  const [reverseTarget, setReverseTarget] = useState<JournalEntry | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reversing, setReversing] = useState(false);
  // Synchronous lock against double submit (state updates are async).
  const reverseInFlight = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);

    const { data: accountRows } = await supabase
      .from("accounts")
      .select("id,code,name")
      .order("code", { ascending: true });
    const accList = (accountRows ?? []) as Account[];
    setAccounts(accList);
    const accMap = new Map<string, Account>();
    for (const a of accList) accMap.set(a.id, a);
    setAccountMap(accMap);

    try {
      setLinkOptions(await loadLinkOptions());
    } catch (error: unknown) {
      toast.error(
        `Could not load projects and invoices: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const { data: entryRows } = await supabase
      .from("journal_entries")
      .select("id,entry_date,description,reference,source_type,status,project_id,invoice_id")
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300);

    const { data: lineRows } = await supabase
      .from("journal_lines")
      .select("id,journal_entry_id,account_id,debit,credit,memo");

    const linesByEntry = new Map<string, JournalLine[]>();
    for (const l of lineRows ?? []) {
      const arr = linesByEntry.get(l.journal_entry_id) ?? [];
      arr.push({
        id: l.id,
        account_id: l.account_id,
        debit: Number(l.debit),
        credit: Number(l.credit),
        memo: l.memo,
      });
      linesByEntry.set(l.journal_entry_id, arr);
    }

    setEntries(
      ((entryRows ?? []) as Array<Omit<JournalEntry, "lines">>).map((e) => ({
        ...e,
        lines: linesByEntry.get(e.id) ?? [],
      })),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function accountLabel(accountId: string) {
    const a = accountMap.get(accountId);
    return a ? `${a.code} — ${a.name}` : accountId;
  }

  const projectById = useMemo(
    () => new Map(linkOptions.projects.map((p) => [p.id, p])),
    [linkOptions],
  );
  const invoiceById = useMemo(
    () => new Map(linkOptions.invoices.map((i) => [i.id, i])),
    [linkOptions],
  );

  /** "FP-xxxx · title" and the invoice number; empty strings when there is none. */
  function linkText(forProject: string | null, forInvoice: string | null) {
    const project = forProject ? projectById.get(forProject) : undefined;
    const invoice = forInvoice ? invoiceById.get(forInvoice) : undefined;
    return {
      project: project ? projectLabel(project) : "",
      invoice: invoice?.invoice_number ?? "",
    };
  }

  const filtered = entries.filter((e) => {
    if (!q) return true;
    const needle = q.toLowerCase();
    return (
      e.description.toLowerCase().includes(needle) ||
      (e.reference ?? "").toLowerCase().includes(needle) ||
      (e.source_type ?? "").toLowerCase().includes(needle) ||
      Object.values(linkText(e.project_id, e.invoice_id)).some((v) =>
        v.toLowerCase().includes(needle),
      ) ||
      e.lines.some((l) => accountLabel(l.account_id).toLowerCase().includes(needle))
    );
  });

  const reversedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of entries) {
      if (e.reference?.startsWith(REVERSAL_PREFIX))
        ids.add(e.reference.slice(REVERSAL_PREFIX.length));
    }
    return ids;
  }, [entries]);

  // original entry id -> the reversal entry that points at it (if that reversal is in the loaded list)
  const reversalOf = useMemo(() => {
    const m = new Map<string, JournalEntry>();
    for (const e of entries) {
      if (e.reference?.startsWith(REVERSAL_PREFIX))
        m.set(e.reference.slice(REVERSAL_PREFIX.length), e);
    }
    return m;
  }, [entries]);

  function isEdited(entry: JournalEntry) {
    return !!reversalOf.get(entry.id)?.description.includes(EDIT_MARKER);
  }

  function canEditEntry(e: JournalEntry) {
    return (
      canEdit &&
      e.source_type === "manual" &&
      !e.reference?.startsWith(REVERSAL_PREFIX) &&
      !reversedIds.has(e.id)
    );
  }

  function showReversal(entryId: string) {
    const rev = reversalOf.get(entryId);
    if (!rev) return;
    setQ("");
    setExpanded((prev) => new Set(prev).add(rev.id));
    setTimeout(
      () =>
        document
          .getElementById(`journal-entry-${rev.id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" }),
      50,
    );
  }

  /** The project and invoice an entry is tied to, read from the database. */
  async function freshLinks(entryId: string) {
    const { data, error } = await supabase
      .from("journal_entries")
      .select("project_id,invoice_id")
      .eq("id", entryId)
      .single();
    if (error) throw error;
    return data as unknown as { project_id: string | null; invoice_id: string | null };
  }

  async function openEdit(entry: JournalEntry) {
    if (openingEditId) return;
    setOpeningEditId(entry.id);
    try {
      // Authoritative checks against the database; the list is capped and may be stale.
      const { data: existing, error: existingError } = await supabase
        .from("journal_entries")
        .select("id")
        .eq("reference", REVERSAL_PREFIX + entry.id)
        .limit(1);
      if (existingError) throw existingError;
      if (existing && existing.length > 0) {
        toast.error("This entry has already been reversed or edited.");
        await load();
        return;
      }
      const { data: freshLines, error: linesError } = await supabase
        .from("journal_lines")
        .select("id,account_id,debit,credit,memo")
        .eq("journal_entry_id", entry.id);
      if (linesError) throw linesError;
      const links = await freshLinks(entry.id);

      const fresh: JournalLine[] = (freshLines ?? []).map((l) => ({
        id: l.id,
        account_id: l.account_id,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        memo: l.memo ?? null,
      }));
      const draft: DraftLine[] = fresh.map((l) => ({
        account_id: l.account_id,
        debit: l.debit > 0 ? String(l.debit) : "",
        credit: l.credit > 0 ? String(l.credit) : "",
        memo: l.memo ?? "",
      }));
      while (draft.length < 2) draft.push(emptyLine());

      setEditTarget({ ...entry, ...links, lines: fresh });
      setProjectId(links.project_id ?? "");
      if (links.invoice_id && invoiceById.get(links.invoice_id)?.status === "void") {
        setInvoiceId("");
        toast.info("This entry's invoice is now void, so it is left off the corrected entry.");
      } else {
        setInvoiceId(links.invoice_id ?? "");
      }
      setEntryDate(entry.entry_date);
      setDescription(entry.description ?? "");
      setReference(entry.reference ?? "");
      setLines(draft);
      setEditReason("");
      setConfirmingEdit(false);
      setOpen(true);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setOpeningEditId(null);
    }
  }

  function closeEntryDialog() {
    setOpen(false);
    setEditTarget(null);
    setConfirmingEdit(false);
    setEditReason("");
  }

  async function handleEditSave() {
    if (!editTarget || editInFlight.current) return;
    const payload = validateForm();
    if (!payload) {
      setConfirmingEdit(false);
      return;
    }
    if (!editReason.trim()) {
      toast.error("A reason is required.");
      setConfirmingEdit(false);
      return;
    }
    editInFlight.current = true;
    setSubmitting(true);
    try {
      const { error } = await (
        supabase as unknown as {
          rpc: (
            fn: "edit_manual_journal_entry",
            args: Record<string, unknown>,
          ) => PromiseLike<{ error: { message: string } | null }>;
        }
      ).rpc("edit_manual_journal_entry", {
        p_entry_id: editTarget.id,
        p_entry_date: entryDate,
        p_description: description.trim(),
        p_reference: reference.trim() || null,
        p_lines: payload.map((l) => ({
          account_id: l.account_id,
          debit: l.debit,
          credit: l.credit,
          ...(l.memo ? { memo: l.memo } : {}),
        })),
        p_reason: editReason.trim(),
        p_project_id: projectId || null,
        p_invoice_id: invoiceId || null,
      });
      if (error) throw new Error(error.message);
      toast.success("Entry corrected. The original was reversed and a new entry posted.");
      closeEntryDialog();
      resetForm();
      await load();
      // Ledger and report pages read the same tables; drop any cached copies.
      await queryClient.invalidateQueries();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : String(error));
      setConfirmingEdit(false);
    } finally {
      editInFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleReverse() {
    if (!reverseTarget || reverseInFlight.current) return;
    const reason = reverseReason.trim();
    if (!reason) {
      toast.error("A reason is required to reverse an entry.");
      return;
    }
    reverseInFlight.current = true;
    setReversing(true);
    try {
      const original = reverseTarget;
      const ref = REVERSAL_PREFIX + original.id;

      // Authoritative duplicate check (the list is capped at 300 rows and may be stale).
      const { data: existing, error: existingError } = await supabase
        .from("journal_entries")
        .select("id")
        .eq("reference", ref)
        .limit(1);
      if (existingError) throw existingError;
      if (existing && existing.length > 0) throw new Error("This entry has already been reversed.");

      const { data: freshLines, error: linesError } = await supabase
        .from("journal_lines")
        .select("account_id,debit,credit,memo")
        .eq("journal_entry_id", original.id);
      if (linesError) throw linesError;
      if (!freshLines || freshLines.length < 2) throw new Error("Entry has no lines to reverse.");

      // Exact opposite: every debit becomes a credit of the same amount on the same account.
      const payload = freshLines.map((l) => ({
        account_id: l.account_id,
        debit: Number(l.credit) || 0,
        credit: Number(l.debit) || 0,
        memo: `Reversal${l.memo ? `: ${l.memo}` : ""}`,
      }));

      // The reversal carries the same project and invoice, so the two cancel out there.
      const links = await freshLinks(original.id);
      let reversalInvoiceId = links.invoice_id;
      if (reversalInvoiceId) {
        const { data: invoice, error: invoiceError } = await supabase
          .from("invoices")
          .select("status")
          .eq("id", reversalInvoiceId)
          .single();
        if (invoiceError) throw invoiceError;
        // The database refuses a void invoice; the project link alone still nets the reversal.
        if (invoice.status === "void") reversalInvoiceId = null;
      }

      const description = `Reversal of: ${original.description} (Reason: ${reason})`;
      const { data: entryId, error } = await supabase.rpc("create_manual_journal_entry", {
        p_entry_date: todayISO(),
        p_description: description,
        p_reference: ref,
        p_lines: payload,
        p_project_id: links.project_id,
        p_invoice_id: reversalInvoiceId,
      });
      if (error) {
        // The unique index on REV: references catches a concurrent reversal the pre-check missed.
        if (
          error.code === "23505" &&
          String(error.message).includes("journal_entries_reversal_ref_uniq")
        ) {
          throw new Error("This entry has already been reversed.");
        }
        throw new Error(error.message);
      }

      await logAudit("journal_entries", entryId as string, "insert", null, {
        entry_date: todayISO(),
        description,
        reference: ref,
        reverses: original.id,
        reason,
        project_id: links.project_id,
        invoice_id: reversalInvoiceId,
        source_type: "manual",
        lines: payload,
      });

      toast.success("Entry reversed.");
      setReverseTarget(null);
      setReverseReason("");
      await load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      reverseInFlight.current = false;
      setReversing(false);
    }
  }

  function resetForm() {
    setEntryDate(todayISO());
    setDescription("");
    setReference("");
    setLines([emptyLine(), emptyLine()]);
    setProjectId("");
    setInvoiceId("");
  }

  function openNewEntry() {
    resetForm();
    setOpen(true);
  }

  function updateLine(index: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function addLine() {
    setLines((prev) => [...prev, emptyLine()]);
  }

  function removeLine(index: number) {
    setLines((prev) => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== index)));
  }

  const totals = useMemo(() => {
    const debit = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
    const credit = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
    return { debit, credit, diff: Math.round((debit - credit) * 100) / 100 };
  }, [lines]);

  type CleanLine = { account_id: string; debit: number; credit: number; memo: string | null };

  /** Shared by create and edit. Shows a toast and returns null when the form is not valid. */
  function validateForm(): CleanLine[] | null {
    if (!description.trim()) {
      toast.error("Description is required.");
      return null;
    }
    if (editTarget && reference.trim().toUpperCase().startsWith(REVERSAL_PREFIX)) {
      toast.error("The reference cannot start with REV:.");
      return null;
    }

    const cleanLines = lines.filter(
      (l) => l.account_id && (Number(l.debit) > 0 || Number(l.credit) > 0),
    );

    if (cleanLines.length < 2) {
      toast.error("Add at least two lines with an account and an amount.");
      return null;
    }

    for (const l of cleanLines) {
      if (Number(l.debit) > 0 && Number(l.credit) > 0) {
        toast.error("A line can't have both a debit and a credit — split it into two lines.");
        return null;
      }
    }

    if (totals.diff !== 0) {
      toast.error(
        `Entry is not balanced. Debits ${totals.debit.toFixed(2)} vs credits ${totals.credit.toFixed(2)}.`,
      );
      return null;
    }

    return cleanLines.map((l) => ({
      account_id: l.account_id,
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
      memo: l.memo.trim() || null,
    }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const payload = validateForm();
    if (!payload) return;

    if (editTarget) {
      if (!editReason.trim()) {
        toast.error("A reason is required.");
        return;
      }
      setConfirmingEdit(true);
      return;
    }

    setSubmitting(true);
    try {
      const { data: entryId, error } = await supabase.rpc("create_manual_journal_entry", {
        p_entry_date: entryDate,
        p_description: description.trim(),
        p_reference: reference.trim() || null,
        p_lines: payload,
        p_project_id: projectId || null,
        p_invoice_id: invoiceId || null,
      });

      if (error) throw error;

      await logAudit("journal_entries", entryId as string, "insert", null, {
        entry_date: entryDate,
        description: description.trim(),
        reference: reference.trim() || null,
        project_id: projectId || null,
        invoice_id: invoiceId || null,
        source_type: "manual",
        lines: payload,
      });

      toast.success("Journal entry posted.");
      setOpen(false);
      resetForm();
      await load();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fade-in">
      <div className="flex items-end justify-between flex-wrap gap-4 mb-6">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">Journal</h1>
          <p className="text-muted-foreground mt-1">
            Every double-entry posting to the general ledger, most recent first. Click an entry to
            see its debit and credit lines.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search description, ref, account…"
              className="pl-8"
            />
          </div>
          <CsvButton
            name="journal"
            headers={[
              "Date",
              "Description",
              "Source",
              "Reference",
              "Project",
              "Invoice",
              "Account",
              "Memo",
              "Debit",
              "Credit",
            ]}
            rows={filtered.flatMap((e) =>
              e.lines.map((l) => [
                e.entry_date,
                e.description,
                e.source_type,
                e.reference,
                linkText(e.project_id, e.invoice_id).project,
                linkText(e.project_id, e.invoice_id).invoice,
                accountLabel(l.account_id),
                l.memo,
                l.debit || "",
                l.credit || "",
              ]),
            )}
          />
          <Button onClick={openNewEntry}>
            <Plus className="h-4 w-4 mr-2" />
            New entry
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border bg-card p-10 text-center text-muted-foreground">
          No journal entries found.
        </div>
      ) : (
        <div className="rounded-xl border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left">
              <tr>
                <th className="p-3 w-8"></th>
                <th className="p-3">Date</th>
                <th className="p-3">Description</th>
                <th className="p-3">Source</th>
                <th className="p-3">Reference</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Status</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => {
                const total = entry.lines.reduce((sum, l) => sum + l.debit, 0);
                const isOpen = expanded.has(entry.id);
                const isBalanced =
                  Math.abs(
                    entry.lines.reduce((s, l) => s + l.debit, 0) -
                      entry.lines.reduce((s, l) => s + l.credit, 0),
                  ) < 0.01;
                return (
                  <Fragment key={entry.id}>
                    <tr
                      id={`journal-entry-${entry.id}`}
                      className="border-t cursor-pointer hover:bg-surface/60"
                      onClick={() => toggle(entry.id)}
                    >
                      <td className="p-3">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        )}
                      </td>
                      <td className="p-3 whitespace-nowrap">{entry.entry_date}</td>
                      <td className="p-3">
                        {entry.description}
                        {(entry.project_id || entry.invoice_id) && (
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {Object.values(linkText(entry.project_id, entry.invoice_id))
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-muted-foreground capitalize">
                        {entry.source_type ?? "—"}
                      </td>
                      <td className="p-3 text-muted-foreground">{entry.reference ?? "—"}</td>
                      <td className="p-3 text-right font-medium">{total.toFixed(2)}</td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs ${
                            isBalanced
                              ? "bg-emerald-500/10 text-emerald-700"
                              : "bg-rose-500/10 text-rose-700"
                          }`}
                        >
                          {isBalanced ? "balanced" : "unbalanced"}
                        </span>
                        {reversedIds.has(entry.id) &&
                          (isEdited(entry) ? (
                            <button
                              type="button"
                              title="Edited — show the reversal entry"
                              onClick={(e) => {
                                e.stopPropagation();
                                showReversal(entry.id);
                              }}
                              className="ml-1 inline-flex items-center rounded-full bg-sky-500/10 px-2 py-0.5 text-xs text-sky-700 underline-offset-2 hover:underline"
                            >
                              Edited
                            </button>
                          ) : (
                            <span className="ml-1 inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-700">
                              reversed
                            </span>
                          ))}
                      </td>
                      <td className="p-3 text-right">
                        {canEditEntry(entry) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={openingEditId !== null}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openEdit(entry);
                            }}
                          >
                            <Pencil className="mr-1 h-4 w-4" />
                            Edit
                          </Button>
                        )}
                        {entry.source_type &&
                          entry.source_type !== "manual" &&
                          !entry.reference?.startsWith(REVERSAL_PREFIX) && (
                            <div className="mt-1 max-w-[14rem] text-xs text-muted-foreground">
                              Correct this from the Invoices / Bills / Payments page.
                            </div>
                          )}
                        {!entry.reference?.startsWith(REVERSAL_PREFIX) &&
                          !reversedIds.has(entry.id) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReverseReason("");
                                setReverseTarget(entry);
                              }}
                            >
                              <Undo2 className="mr-1 h-4 w-4" />
                              Reverse
                            </Button>
                          )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-t bg-surface/40">
                        <td colSpan={8} className="p-0">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="text-sm text-muted-foreground">
                                <th className="p-2 pl-12 text-left font-normal">Account</th>
                                <th className="p-2 text-left font-normal">Memo</th>
                                <th className="p-2 text-right font-normal">Debit</th>
                                <th className="p-2 text-right font-normal pr-4">Credit</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entry.lines.map((line) => (
                                <tr key={line.id} className="border-t border-border/50">
                                  <td className="p-2 pl-12">{accountLabel(line.account_id)}</td>
                                  <td className="p-2 text-muted-foreground">{line.memo ?? "—"}</td>
                                  <td className="p-2 text-right">
                                    {line.debit > 0 ? line.debit.toFixed(2) : ""}
                                  </td>
                                  <td className="p-2 text-right pr-4">
                                    {line.credit > 0 ? line.credit.toFixed(2) : ""}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={(next) => !submitting && !next && closeEntryDialog()}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          {editTarget && confirmingEdit ? (
            <>
              <DialogHeader>
                <DialogTitle>Confirm the correction</DialogTitle>
                <DialogDescription>
                  Check the old and new lines. The original entry will be reversed and the new one
                  posted to the ledger immediately.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="min-w-0 rounded-lg border p-3">
                  <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                    Old
                  </div>
                  <div className="break-words text-sm">
                    {editTarget.entry_date} · {editTarget.description}
                  </div>
                  <div className="break-words text-xs text-muted-foreground">
                    Ref: {editTarget.reference ?? "—"}
                  </div>
                  <div className="break-words text-xs text-muted-foreground">
                    Project: {linkText(editTarget.project_id, null).project || "—"} · Invoice:{" "}
                    {linkText(null, editTarget.invoice_id).invoice || "—"}
                  </div>
                  <div className="mt-2 space-y-1">
                    {editTarget.lines.map((l) => (
                      <div key={l.id} className="flex justify-between gap-2 text-sm">
                        <span className="min-w-0 break-words">{accountLabel(l.account_id)}</span>
                        <span className="shrink-0">
                          {l.debit > 0 ? `Dr ${l.debit.toFixed(2)}` : `Cr ${l.credit.toFixed(2)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="min-w-0 rounded-lg border border-primary/40 p-3">
                  <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                    New
                  </div>
                  <div className="break-words text-sm">
                    {entryDate} · {description.trim()}
                  </div>
                  <div className="break-words text-xs text-muted-foreground">
                    Ref: {reference.trim() || "—"}
                  </div>
                  <div className="break-words text-xs text-muted-foreground">
                    Project: {linkText(projectId, null).project || "—"} · Invoice:{" "}
                    {linkText(null, invoiceId).invoice || "—"}
                  </div>
                  <div className="mt-2 space-y-1">
                    {lines
                      .filter((l) => l.account_id && (Number(l.debit) > 0 || Number(l.credit) > 0))
                      .map((l, i) => (
                        <div key={i} className="flex justify-between gap-2 text-sm">
                          <span className="min-w-0 break-words">{accountLabel(l.account_id)}</span>
                          <span className="shrink-0">
                            {Number(l.debit) > 0
                              ? `Dr ${Number(l.debit).toFixed(2)}`
                              : `Cr ${Number(l.credit).toFixed(2)}`}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
              <p className="break-words text-sm">
                <span className="text-muted-foreground">Reason: </span>
                {editReason.trim()}
              </p>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setConfirmingEdit(false)}
                >
                  Back
                </Button>
                <Button type="button" disabled={submitting} onClick={() => void handleEditSave()}>
                  {submitting ? "Saving…" : "Confirm and save"}
                </Button>
              </DialogFooter>
            </>
          ) : (
          <>
          <DialogHeader>
            <DialogTitle>{editTarget ? "Edit journal entry" : "New journal entry"}</DialogTitle>
            <DialogDescription>
              {editTarget
                ? "The original entry will be reversed and a corrected entry posted. Both stay in the ledger and the audit log. Debits must equal credits."
                : "Post a manual double-entry transaction — payroll, adjustments, opening balances, and anything else that doesn't come from an invoice or bill. Debits must equal credits."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label>Reference (optional)</Label>
                <Input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. Payroll — September 2026"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. September 2026 staff payroll"
                required
              />
            </div>

            <JournalLinkFields
              options={linkOptions}
              projectId={projectId}
              invoiceId={invoiceId}
              onChange={(project, invoice) => {
                setProjectId(project);
                setInvoiceId(invoice);
              }}
            />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Lines</Label>
                <Button type="button" variant="outline" size="sm" onClick={addLine}>
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add line
                </Button>
              </div>

              <div className="space-y-2">
                {lines.map((line, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-1 md:grid-cols-[1fr_100px_100px_1fr_32px] gap-2 items-start rounded-md border p-2"
                  >
                    <Select
                      value={line.account_id}
                      onValueChange={(value) => updateLine(index, { account_id: value })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Account" />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Debit"
                      value={line.debit}
                      onChange={(e) =>
                        updateLine(index, {
                          debit: e.target.value,
                          credit: e.target.value ? "" : line.credit,
                        })
                      }
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Credit"
                      value={line.credit}
                      onChange={(e) =>
                        updateLine(index, {
                          credit: e.target.value,
                          debit: e.target.value ? "" : line.debit,
                        })
                      }
                    />
                    <Input
                      placeholder="Memo (optional)"
                      value={line.memo}
                      onChange={(e) => updateLine(index, { memo: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={lines.length <= 2}
                      onClick={() => removeLine(index)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>

              <div
                className={`flex items-center justify-between rounded-md px-3 py-2 text-sm ${
                  totals.diff === 0
                    ? "bg-emerald-500/10 text-emerald-700"
                    : "bg-rose-500/10 text-rose-700"
                }`}
              >
                <span>Debits: {totals.debit.toFixed(2)}</span>
                <span>Credits: {totals.credit.toFixed(2)}</span>
                <span>
                  {totals.diff === 0 ? "Balanced" : `Out by ${Math.abs(totals.diff).toFixed(2)}`}
                </span>
              </div>
            </div>

            {editTarget && (
              <div className="space-y-1.5">
                <Label htmlFor="editReason">Reason for the change (required)</Label>
                <Textarea
                  id="editReason"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g. Wrong account used"
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeEntryDialog}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  submitting || totals.diff !== 0 || (!!editTarget && !editReason.trim())
                }
              >
                {editTarget ? "Review changes" : submitting ? "Posting…" : "Post entry"}
              </Button>
            </DialogFooter>
          </form>
          </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={reverseTarget !== null}
        title="Reverse this journal entry?"
        description={
          <>
            Posts a new entry dated today with every debit and credit swapped, referencing the
            original ({reverseTarget?.description}).
            {reverseTarget?.source_type && reverseTarget.source_type !== "manual"
              ? ` This entry was generated by the ${reverseTarget.source_type} flow; reversing it does not change the source document's status.`
              : ""}
          </>
        }
        confirmLabel="Post reversal"
        busy={reversing}
        confirmDisabled={!reverseReason.trim()}
        onConfirm={() => void handleReverse()}
        onCancel={() => setReverseTarget(null)}
      >
        <div className="space-y-2">
          <Label htmlFor="reverseReason">Reason (required)</Label>
          <Textarea
            id="reverseReason"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            placeholder="Why is this entry being reversed?"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
