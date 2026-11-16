import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { downloadCsv } from "@/lib/pdf";
import { FileDown, Pencil, Calendar, Trash2, Filter, Save, PauseCircle, PlayCircle } from "lucide-react";
import { FaRecycle, FaUndo } from "react-icons/fa";
import DeleteProjectDialog from "@/components/DeleteProjectDialog";
import { errorMessage } from "@/lib/errorMessage";
import { PROGRESS_CATEGORIES } from "@/lib/progress";
import { SERVICES, type ServiceKey } from "@/lib/services";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { getUserCached } from "@/lib/auth-cache";
import { ProjectSearchBar, NoProjectsMatch } from "@/components/ProjectSearchBar";
import { useProjectSearchParam } from "@/hooks/useProjectSearchParam";
import { matchesProjectSearch } from "@/lib/projectSearch";
import { useMyRoles } from "@/lib/auth";
import { Textarea } from "@/components/ui/textarea";
import { ON_HOLD_NOTICE, canManageHold, canPutOnHold } from "@/lib/projectState";

interface Row {
  id: string;
  jobNo: string;
  date: string;
  engineer: string | null;
  title: string;
  service: string;
  location: string;
  quotedAmt: number | null;
  paidByClient: number;
  amountDue: number | null;
  vendorAssignmentId: string | null;
  vendorId: string | null;
  vendorName: string | null;
  vendorQuoted: number | null;
  variance: number | null;
  amountPayable: number | null;
  paidToVendor: number;
  dueToVendor: number | null;
  margin: number | null;
  marginPercent: number | null;
  workDoneDate: string | null;
  comment: string;
  status: string;
  progress: string;
  progressSet: boolean;
  clientName: string | null;
  onHold: boolean;
  onHoldReason: string | null;
  onHoldAt: string | null;
  onHoldBy: string | null;
}

interface ArchivedProject {
  id: string;
  job_number: string | null;
  title: string;
  location: string | null;
  archived_at: string | null;
}

interface Props {
  onCommentChange: (projectId: string, comment: string) => void;
}

const ON_HOLD_FILTER = "__on_hold";
const COMMENT_MAX_LENGTH = 1000;
const COMMENT_PREVIEW_LENGTH = 140;

/** One-line-safe preview: collapse whitespace and cut at ~140 characters on a word boundary. */
function commentPreview(comment: string) {
  const flat = comment.replace(/\s+/g, " ").trim();
  if (flat.length <= COMMENT_PREVIEW_LENGTH) return { text: flat, truncated: false };
  const cut = flat.slice(0, COMMENT_PREVIEW_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return {
    text: (lastSpace > COMMENT_PREVIEW_LENGTH * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd(),
    truncated: true,
  };
}

function getProgress(status: string, amountDue: number | null) {
  if (status === "rejected") return "Rejected";
  if (status === "requested") return "Awaiting approval";
  if (status === "inspected") return "Awaiting quotation";
  if (status === "quoted") return "Awaiting approval";
  if (status === "approved") return "Awaiting funds";
  if (status === "completed")
    return amountDue != null && amountDue > 0 ? "Complete with balance" : "Complete fully paid";
  return "Work in progress";
}

export default function WorkDataSheet({ onCommentChange }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingCommentIds, setSavingCommentIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editService, setEditService] = useState<ServiceKey | "">("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [vendorOptions, setVendorOptions] = useState<{ id: string; name: string }[]>([]);
  const [vendorRow, setVendorRow] = useState<Row | null>(null);
  const [vendorPickId, setVendorPickId] = useState("");
  const [vendorQuotedInput, setVendorQuotedInput] = useState("");
  const [vendorPayableInput, setVendorPayableInput] = useState("");
  const [vendorPaidInput, setVendorPaidInput] = useState("");
  const [savingVendor, setSavingVendor] = useState(false);
  const [progressFilter, setProgressFilter] = useState("all");
  const [commentFilter, setCommentFilter] = useState("");
  const [projectSearch, setProjectSearch] = useProjectSearchParam();
  const [showCommentFilter, setShowCommentFilter] = useState(false);
  const [deletedProjectsOpen, setDeletedProjectsOpen] = useState(false);
  const [deletedProjects, setDeletedProjects] = useState<ArchivedProject[]>([]);
  const [loadingDeletedProjects, setLoadingDeletedProjects] = useState(false);
  const [restoringProjectId, setRestoringProjectId] = useState<string | null>(null);
  const { roles } = useMyRoles();
  const canHold = canManageHold(roles);
  const [holdRow, setHoldRow] = useState<Row | null>(null);
  const [holdReason, setHoldReason] = useState("");
  const [resumeRow, setResumeRow] = useState<Row | null>(null);
  const [holdBusy, setHoldBusy] = useState(false);
  const [commentRow, setCommentRow] = useState<Row | null>(null);
  const [commentDraft, setCommentDraft] = useState("");

  useEffect(() => {
    supabase
      .from("vendors")
      .select("id,name")
      .order("name")
      .then(({ data }) => {
        setVendorOptions((data ?? []) as { id: string; name: string }[]);
      });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: projects } = await (supabase.from("projects") as any)
      .select(
        "id,job_number,client_id,title,service,location,status,created_at,updated_at,work_comment,engineer_id,on_hold,on_hold_reason,on_hold_at,on_hold_by,quotations(id,grand_total,created_at)",
      )
      .eq("archived", false)
      .order("created_at", { ascending: false });

    const projectRows = (projects ?? []) as any[];

    const engineerIds = Array.from(
      new Set(
        projectRows.flatMap((project) => [project.engineer_id, project.client_id, project.on_hold_by]).filter(Boolean),
      ),
    ) as string[];
    const { data: engineerProfiles } = engineerIds.length
      ? await supabase.from("profiles").select("id,full_name").in("id", engineerIds)
      : { data: [] as { id: string; full_name: string | null }[] };
    const engineerNames = (engineerProfiles ?? []).reduce<Record<string, string>>((map, profile) => {
      map[profile.id] = profile.full_name ?? "";
      return map;
    }, {});

    // Progress picked by the mini admin on the Engineer page. Projects without one
    // fall back to the automatic guess from their status.
    const { data: progressRows, error: progressError } = await (supabase as any)
      .from("project_progress")
      .select("project_id,progress");
    if (progressError) console.error("Could not load project progress", progressError);
    const manualProgress = ((progressRows ?? []) as { project_id: string; progress: string }[]).reduce<
      Record<string, string>
    >((map, row) => {
      map[row.project_id] = row.progress;
      return map;
    }, {});

    const quotationIds = projectRows
      .flatMap((p) => (Array.isArray(p.quotations) ? p.quotations : []))
      .map((q: any) => q.id);

    const { data: invoices } = quotationIds.length
      ? await supabase
          .from("invoices")
          .select("id,quotation_id,total")
          .neq("status", "void")
          .in("quotation_id", quotationIds)
      : { data: [] as any[] };

    const invoiceIds = (invoices ?? []).map((i: any) => i.id);
    const { data: allocations } = invoiceIds.length
      ? await supabase
          .from("payment_allocations")
          .select("invoice_id,amount_applied,payments!inner(voided_at)")
          .is("payments.voided_at", null)
          .in("invoice_id", invoiceIds)
      : { data: [] as any[] };

    const paidByInvoice = (allocations ?? []).reduce<Record<string, number>>((map, a: any) => {
      map[a.invoice_id] = (map[a.invoice_id] ?? 0) + Number(a.amount_applied ?? 0);
      return map;
    }, {});

    const invoiceByQuotation = (invoices ?? []).reduce<Record<string, any>>((map, inv: any) => {
      map[inv.quotation_id] = inv;
      return map;
    }, {});

    const projectIds = projectRows.map((p) => p.id);
    const { data: vendorAssignments } = projectIds.length
      ? await supabase
          .from("project_vendor_assignments")
          .select(
            "id,project_id,vendor_id,cost,amount_payable,amount_paid,status,created_at,vendors(name)",
          )
          .in("project_id", projectIds)
      : { data: [] as any[] };

    const vendorByProject: Record<string, any> = {};
    for (const va of vendorAssignments ?? []) {
      const existing = vendorByProject[(va as any).project_id];
      if (!existing) {
        vendorByProject[(va as any).project_id] = va;
        continue;
      }
      const existingApproved = existing.status === "approved";
      const candidateApproved = (va as any).status === "approved";
      if (candidateApproved && !existingApproved) {
        vendorByProject[(va as any).project_id] = va;
      } else if (candidateApproved === existingApproved) {
        if (new Date((va as any).created_at).getTime() > new Date(existing.created_at).getTime()) {
          vendorByProject[(va as any).project_id] = va;
        }
      }
    }

    const built: Row[] = projectRows.map((p) => {
      const quotationsArr = Array.isArray(p.quotations) ? p.quotations : [];
      const latestQuotation = quotationsArr.sort(
        (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )[0];
      const quotedAmt = latestQuotation?.grand_total ?? null;
      const invoice = latestQuotation ? invoiceByQuotation[latestQuotation.id] : null;
      const paidByClient = invoice ? (paidByInvoice[invoice.id] ?? 0) : 0;
      const amountDue = quotedAmt != null ? Number((quotedAmt - paidByClient).toFixed(2)) : null;

      const va = vendorByProject[p.id];
      const vendorAssignmentId = va?.id ?? null;
      const vendorId = va?.vendor_id ?? null;
      const vendorName = va?.vendors?.name ?? null;
      const vendorQuoted = va?.cost != null ? Number(va.cost) : null;
      const amountPayable = va?.amount_payable != null ? Number(va.amount_payable) : vendorQuoted;
      const paidToVendor = va?.amount_paid != null ? Number(va.amount_paid) : 0;
      const variance =
        amountPayable != null && vendorQuoted != null
          ? Number((amountPayable - vendorQuoted).toFixed(2))
          : null;
      const dueToVendor =
        amountPayable != null ? Number((amountPayable - paidToVendor).toFixed(2)) : null;
      const margin =
        quotedAmt != null && amountPayable != null
          ? Number((quotedAmt - amountPayable).toFixed(2))
          : null;
      const marginPercent =
        margin != null && amountPayable
          ? Number(((margin / amountPayable) * 100).toFixed(1))
          : null;

      return {
        id: p.id,
        service: p.service,
        jobNo: p.job_number ?? "—",
        date: p.created_at,
        engineer: p.engineer_id ? engineerNames[p.engineer_id] || null : null,
        clientName: p.client_id ? engineerNames[p.client_id] || null : null,
        onHold: p.on_hold === true,
        onHoldReason: p.on_hold_reason ?? null,
        onHoldAt: p.on_hold_at ?? null,
        onHoldBy: p.on_hold_by ? engineerNames[p.on_hold_by] || null : null,
        title: p.title,
        location: p.location ?? "—",
        quotedAmt,
        paidByClient,
        amountDue,
        vendorAssignmentId,
        vendorId,
        vendorName,
        vendorQuoted,
        variance,
        amountPayable,
        paidToVendor,
        dueToVendor,
        margin,
        marginPercent,
        workDoneDate: p.status === "completed" ? p.updated_at : null,
        comment: p.work_comment ?? "",
        status: p.status,
        // A rejected project is closed, so it shows Rejected even if a progress was set earlier.
        progress:
          p.status === "rejected"
            ? getProgress(p.status, amountDue)
            : (manualProgress[p.id] ?? getProgress(p.status, amountDue)),
        progressSet: p.id in manualProgress,
      };
    });

    setRows(built);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openComment(r: Row) {
    setCommentDraft(r.comment);
    setCommentRow(r);
  }

  async function saveComment(id: string, value: string) {
    const comment = value.slice(0, COMMENT_MAX_LENGTH);
    setSavingCommentIds((current) => new Set(current).add(id));
    const { error } = await supabase.from("projects").update({ work_comment: comment }).eq("id", id);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success("Comment saved");
      setRows((prev) => prev.map((row) => (row.id === id ? { ...row, comment } : row)));
      onCommentChange(id, comment);
      setCommentRow(null);
    }
    setSavingCommentIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }

  function openEdit(r: Row) {
    setEditingId(r.id);
    setEditTitle(r.title);
    setEditService(r.service as ServiceKey);
  }

  async function saveEdit() {
    if (!editingId || !editTitle.trim() || !editService) return;
    setSavingEdit(true);
    const { error } = await supabase
      .from("projects")
      .update({ title: editTitle.trim(), service: editService })
      .eq("id", editingId);
    setSavingEdit(false);
    if (error) return toast.error(error.message);
    toast.success("Project updated");
    setEditingId(null);
    load();
  }

  async function scheduleProject(r: Row) {
    if (r.status === "rejected") {
      toast.error("This project was rejected and is closed.");
      return;
    }
    if (r.onHold) {
      toast.error(ON_HOLD_NOTICE);
      return;
    }
    const startDate = window.prompt("Schedule start date (YYYY-MM-DD)", "");
    if (startDate === null) return;
    const endDate = window.prompt("Schedule end date (YYYY-MM-DD)", "");
    if (endDate === null) return;
    const { error } = await supabase
      .from("projects")
      .update({
        scheduled_date: startDate.trim() || null,
        scheduled_end_date: endDate.trim() || null,
        status: "scheduled",
      })
      .eq("id", r.id);
    if (error) return toast.error(errorMessage(error, "Could not update the schedule"));
    toast.success("Schedule updated");
    load();
  }

  async function confirmHold() {
    const reason = holdReason.trim();
    if (!holdRow || !reason) return;
    setHoldBusy(true);
    const { error } = await (supabase.from("projects") as any)
      .update({ on_hold: true, on_hold_reason: reason })
      .eq("id", holdRow.id);
    setHoldBusy(false);
    if (error) return toast.error(errorMessage(error, "Could not put the project on hold"));
    toast.success("Project put on hold");
    setHoldRow(null);
    setHoldReason("");
    await load();
  }

  async function confirmResume() {
    if (!resumeRow) return;
    setHoldBusy(true);
    const { error } = await (supabase.from("projects") as any)
      .update({ on_hold: false })
      .eq("id", resumeRow.id);
    setHoldBusy(false);
    if (error) return toast.error(errorMessage(error, "Could not resume the project"));
    toast.success("Project resumed");
    setResumeRow(null);
    await load();
  }

  function openVendorDialog(r: Row) {
    setVendorRow(r);
    setVendorPickId(r.vendorId ?? "");
    setVendorQuotedInput(r.vendorQuoted != null ? String(r.vendorQuoted) : "");
    setVendorPayableInput(r.amountPayable != null ? String(r.amountPayable) : "");
    setVendorPaidInput(String(r.paidToVendor ?? 0));
  }

  async function saveVendor() {
    if (!vendorRow) return;
    const quoted = parseFloat(vendorQuotedInput);
    if (!vendorPickId) {
      toast.error("Select a vendor");
      return;
    }
    if (Number.isNaN(quoted)) {
      toast.error("Enter the amount quoted by the vendor");
      return;
    }
    const payable = vendorPayableInput.trim() === "" ? quoted : parseFloat(vendorPayableInput);
    const paid = vendorPaidInput.trim() === "" ? 0 : parseFloat(vendorPaidInput);
    setSavingVendor(true);
    if (vendorRow.vendorAssignmentId) {
      const { error } = await supabase
        .from("project_vendor_assignments")
        .update({
          vendor_id: vendorPickId,
          cost: quoted,
          amount_payable: payable,
          amount_paid: paid,
        })
        .eq("id", vendorRow.vendorAssignmentId);
      setSavingVendor(false);
      if (error) return toast.error(error.message);
    } else {
      const { data: userData } = await getUserCached();
      if (!userData?.user) {
        setSavingVendor(false);
        toast.error("Not signed in");
        return;
      }
      const { error } = await supabase.from("project_vendor_assignments").insert({
        project_id: vendorRow.id,
        vendor_id: vendorPickId,
        cost: quoted,
        amount_payable: payable,
        amount_paid: paid,
        assigned_by: userData.user.id,
        status: "approved",
      });
      setSavingVendor(false);
      if (error) return toast.error(error.message);
    }
    toast.success("Vendor cost saved");
    setVendorRow(null);
    load();
  }

  async function openDeletedProjects() {
    setDeletedProjectsOpen(true);
    setLoadingDeletedProjects(true);
    const { data, error } = await (supabase.from("projects") as any)
      .select("id,job_number,title,location,archived_at")
      .eq("archived", true)
      .order("archived_at", { ascending: false });
    setLoadingDeletedProjects(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setDeletedProjects((data ?? []) as ArchivedProject[]);
  }

  async function restoreProject(project: ArchivedProject) {
    setRestoringProjectId(project.id);
    const { data: restored, error } = await supabase
      .from("projects")
      .update({ archived: false, archived_at: null, archived_by: null })
      .eq("id", project.id)
      .select("id");
    setRestoringProjectId(null);
    if (error || !restored || restored.length === 0) {
      toast.error(
        error
          ? errorMessage(error, "Unable to restore project")
          : "You do not have permission to restore this project.",
      );
      return;
    }
    setDeletedProjects((current) => current.filter((item) => item.id !== project.id));
    toast.success(`Project restored: ${project.title}`);
    load();
  }

  function exportCsv() {
    downloadCsv(
      `work-data-sheet-${Date.now()}.csv`,
      rows.map((r) => ({
        job_id: r.jobNo,
        date: r.date,
        engineer: r.engineer ?? "",
        project_name: r.title,
        location: r.location,
        quoted_amt: r.quotedAmt ?? "",
        amt_paid_by_client: r.paidByClient,
        amount_due: r.amountDue ?? "",
        vendor_name: r.vendorName ?? "",
        amount_quoted_by_vendor: r.vendorQuoted ?? "",
        variance: r.variance ?? "",
        amount_payable: r.amountPayable ?? "",
        amt_paid_to_vendor: r.paidToVendor,
        amount_due_to_vendor: r.dueToVendor ?? "",
        margin: r.margin ?? "",
        margin_percent: r.marginPercent != null ? `${r.marginPercent}%` : "",
        work_done_date: r.workDoneDate ?? "",
        comment: r.comment,
        progress: r.progress,
        on_hold: r.onHold ? "Yes" : "",
      })),
    );
  }

  const fmt = (n: number | null) =>
    n == null
      ? "—"
      : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const displayedRows = rows.filter((r) => {
    const matchesProgress =
      progressFilter === "all" ||
      (progressFilter === ON_HOLD_FILTER ? r.onHold : r.progress === progressFilter);
    const matchesComment = r.comment.toLowerCase().includes(commentFilter.toLowerCase());
    const matchesProjectName = matchesProjectSearch(
      {
        job_number: r.jobNo === "—" ? null : r.jobNo,
        title: r.title,
        client_name: r.clientName,
        location: r.location === "—" ? null : r.location,
        service: r.service,
      },
      projectSearch,
    );
    return matchesProgress && matchesComment && matchesProjectName;
  });
  const totals = displayedRows.reduce(
    (sum, row) => ({
      quotedAmt: sum.quotedAmt + (row.quotedAmt ?? 0),
      paidByClient: sum.paidByClient + row.paidByClient,
      amountDue: sum.amountDue + (row.amountDue ?? 0),
      vendorQuoted: sum.vendorQuoted + (row.vendorQuoted ?? 0),
      variance: sum.variance + (row.variance ?? 0),
      amountPayable: sum.amountPayable + (row.amountPayable ?? 0),
      paidToVendor: sum.paidToVendor + row.paidToVendor,
      dueToVendor: sum.dueToVendor + (row.dueToVendor ?? 0),
      margin: sum.margin + (row.margin ?? 0),
    }),
    {
      quotedAmt: 0,
      paidByClient: 0,
      amountDue: 0,
      vendorQuoted: 0,
      variance: 0,
      amountPayable: 0,
      paidToVendor: 0,
      dueToVendor: 0,
      margin: 0,
    },
  );
  const totalMarginPercent =
    totals.amountPayable !== 0 ? (totals.margin / totals.amountPayable) * 100 : null;

  return (
    <section className="mt-5">
      <ProjectSearchBar
        className="mb-3 sm:max-w-md"
        value={projectSearch}
        onChange={setProjectSearch}
        shown={displayedRows.length}
        total={rows.length}
      />
      <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
        <h2 className="font-display text-xl font-bold">Work Data Sheet</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={openDeletedProjects}
            aria-label="View deleted projects"
            title="View deleted projects"
          >
            <FaRecycle className="h-4 w-4" />
          </Button>
          <select
            value={progressFilter}
            onChange={(e) => setProgressFilter(e.target.value)}
            className="h-9 rounded-md border bg-background px-2 text-xs"
            aria-label="Filter by progress"
          >
            <option value="all">All progress</option>
            {PROGRESS_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
            <option value="Rejected">Rejected</option>
            <option value={ON_HOLD_FILTER}>On hold</option>
          </select>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <FileDown className="h-4 w-4 mr-1" />
            Export CSV
          </Button>
        </div>
      </div>
      <div
        role="region"
        aria-label="Work data sheet"
        tabIndex={0}
        className="sheet-scroll max-h-[calc(100vh-8rem)] min-h-[420px] rounded-2xl border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <table className="w-full min-w-[3380px] table-fixed border-separate border-spacing-0 text-[15px]">
          <colgroup>
            <col style={{ width: 56 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 132 }} />
            <col style={{ width: 320 }} />
            <col style={{ width: 250 }} />
            <col style={{ width: 160 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 180 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 128 }} />
            <col style={{ width: 96 }} />
            <col style={{ width: 150 }} />
            <col style={{ width: 220 }} />
            <col style={{ width: 210 }} />
            <col style={{ width: 334 }} />
          </colgroup>
          <thead>
            <tr className="h-10 text-sm">
              <th
                colSpan={6}
                className="sticky top-0 z-20 whitespace-nowrap border-b bg-[var(--accent)] px-3 text-left font-semibold text-foreground"
              >
                Project
              </th>
              <th
                colSpan={3}
                className="sticky top-0 z-20 whitespace-nowrap border-b bg-[var(--surface)] px-3 text-left font-semibold text-foreground"
              >
                Client
              </th>
              <th
                colSpan={8}
                className="sticky top-0 z-20 whitespace-nowrap border-b bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] px-3 text-left font-semibold text-foreground"
              >
                Vendor
              </th>
              <th
                colSpan={4}
                className="sticky top-0 z-20 whitespace-nowrap border-b bg-[var(--accent)] px-3 text-left font-semibold text-foreground"
              >
                Work done / date
              </th>
            </tr>
            <tr className="h-11 text-sm">
              <th className="sticky left-0 top-10 z-30 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                No.
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Date
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Project ID
              </th>
              <th className="sticky left-[56px] top-10 z-30 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground shadow-[6px_0_8px_-6px_rgba(0,0,0,0.18)]">
                Project Name
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Location
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Engineer
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Quoted Amt
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amt Paid
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amount Due
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Name
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amt Quoted
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Variance
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amt Payable
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amt Paid
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Amt Due
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                Margin
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-right font-semibold text-foreground">
                % Margin
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Work Done/Date
              </th>
              <th className="sticky top-10 z-20 border-b bg-card px-3 text-left font-semibold text-foreground">
                <div className="flex items-center gap-1 whitespace-nowrap">
                  <span>Comment</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => setShowCommentFilter((visible) => !visible)}
                    aria-label="Filter comments"
                    title="Filter comments"
                  >
                    <Filter className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {showCommentFilter && (
                  <Input
                    value={commentFilter}
                    onChange={(e) => setCommentFilter(e.target.value)}
                    placeholder="Filter comments"
                    aria-label="Filter comments"
                    className="mb-1 h-8 min-w-[140px] text-sm font-normal"
                  />
                )}
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Progress
              </th>
              <th className="sticky top-10 z-20 whitespace-nowrap border-b bg-card px-3 text-left font-semibold text-foreground">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={21} className="p-6 text-center text-muted-foreground">
                  Loading…
                </td>
              </tr>
            ) : displayedRows.length === 0 ? (
              <tr>
                <td colSpan={21} className="p-6 text-center text-muted-foreground">
                  {projectSearch.trim() ? "No projects match your search." : "No projects."}
                </td>
              </tr>
            ) : (
              displayedRows.map((r, i) => (
                <tr key={r.id} className="group h-14 transition-colors hover:bg-[color-mix(in_oklch,var(--foreground)_4%,var(--card))]">
                  <td className="sticky left-0 z-10 border-b bg-card px-3 align-middle tabular-nums group-hover:bg-[color-mix(in_oklch,var(--foreground)_4%,var(--card))]">
                    {i + 1}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 align-middle">
                    {new Date(r.date).toLocaleDateString()}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 align-middle">{r.jobNo}</td>
                  <td
                    className="sticky left-[56px] z-10 truncate whitespace-nowrap border-b bg-card px-3 align-middle font-medium shadow-[6px_0_8px_-6px_rgba(0,0,0,0.18)] group-hover:bg-[color-mix(in_oklch,var(--foreground)_4%,var(--card))]"
                    title={r.title}
                  >
                    {r.title}
                  </td>
                  <td className="truncate whitespace-nowrap border-b px-3 align-middle" title={r.location}>
                    {r.location}
                  </td>
                  <td className="truncate whitespace-nowrap border-b px-3 align-middle">
                    {r.engineer ?? "—"}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.quotedAmt)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.paidByClient)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.amountDue)}
                  </td>
                  <td className="truncate whitespace-nowrap border-b px-3 align-middle">
                    {r.vendorName ?? "—"}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.vendorQuoted)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.variance)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.amountPayable)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.paidToVendor)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.dueToVendor)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {fmt(r.margin)}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 text-right align-middle tabular-nums">
                    {r.marginPercent != null ? `${r.marginPercent}%` : "—"}
                  </td>
                  <td className="whitespace-nowrap border-b px-3 align-middle">
                    {r.workDoneDate ? new Date(r.workDoneDate).toLocaleDateString() : "—"}
                  </td>
                  <td className="border-b px-3 align-middle">
                    {(() => {
                      const preview = commentPreview(r.comment);
                      return (
                        <button
                          type="button"
                          onClick={() => openComment(r)}
                          aria-label={`Open comment for ${r.title}`}
                          className="glass-trigger flex h-11 w-full cursor-pointer items-center rounded-xl px-3 text-left text-sm leading-[1.25rem]"
                        >
                          {preview.text ? (
                            <span className="line-clamp-2 break-words">
                              {preview.text}
                              {preview.truncated && (
                                <>
                                  {"… "}
                                  <span className="font-medium text-primary">Read more</span>
                                </>
                              )}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Add comment…</span>
                          )}
                        </button>
                      );
                    })()}
                  </td>
                  <td className="border-b px-3 align-middle">
                    <span
                      title={
                        r.status === "rejected"
                          ? "This project was rejected and is closed"
                          : r.progressSet
                            ? "Set from the Engineer page"
                            : "Automatic until a progress is set on the Engineer page"
                      }
                      aria-label={`Progress for ${r.title}: ${r.progress}`}
                      className={`inline-flex h-7 min-w-[104px] items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-medium ${
                        r.status === "rejected"
                          ? "border border-red-200 bg-red-500/10 text-red-700"
                          : r.progressSet
                            ? "bg-green-100 text-green-800"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {r.progress}
                    </span>
                    {r.onHold && r.status !== "rejected" && (
                      <div className="mt-1 max-w-[200px]">
                        <span className="inline-flex h-6 items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 text-xs font-semibold text-amber-900">
                          <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          On hold
                        </span>
                        <p
                          className="mt-0.5 truncate text-xs text-muted-foreground"
                          title={`${r.onHoldReason ?? ""}${r.onHoldAt ? ` — ${new Date(r.onHoldAt).toLocaleDateString()}` : ""}${r.onHoldBy ? ` by ${r.onHoldBy}` : ""}`}
                        >
                          {r.onHoldReason}
                          {r.onHoldAt ? ` · ${new Date(r.onHoldAt).toLocaleDateString()}` : ""}
                          {r.onHoldBy ? ` · ${r.onHoldBy}` : ""}
                        </p>
                      </div>
                    )}
                  </td>
                  <td className="border-b px-3 align-middle">
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 min-w-11 px-2"
                        onClick={() => openVendorDialog(r)}
                        title="Vendor cost"
                      >
                        <span className="text-sm font-semibold">KES</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 w-9 px-0"
                        onClick={() => openEdit(r)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-9 w-9 px-0"
                        onClick={() => scheduleProject(r)}
                        disabled={r.status === "rejected" || r.onHold}
                        title={
                          r.status === "rejected"
                            ? "This project was rejected and is closed."
                            : r.onHold
                              ? ON_HOLD_NOTICE
                              : "Schedule"
                        }
                      >
                        <Calendar className="h-4 w-4" />
                      </Button>
                      {canHold && r.onHold && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1 px-2 transition-transform active:scale-[0.97]"
                          onClick={() => setResumeRow(r)}
                        >
                          <PlayCircle className="h-4 w-4" aria-hidden="true" />
                          Resume project
                        </Button>
                      )}
                      {canHold && !r.onHold && canPutOnHold(r.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1 px-2 transition-transform active:scale-[0.97]"
                          onClick={() => {
                            setHoldReason("");
                            setHoldRow(r);
                          }}
                        >
                          <PauseCircle className="h-4 w-4" aria-hidden="true" />
                          Put on hold
                        </Button>
                      )}
                      <DeleteProjectDialog projectId={r.id} projectTitle={r.title} onDeleted={load}>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-9 w-9 px-0 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </DeleteProjectDialog>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {!loading && (
            <tfoot>
              <tr className="h-12 bg-[var(--surface)] font-semibold">
                <td
                  colSpan={6}
                  className="sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle"
                >
                  Totals
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.quotedAmt)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.paidByClient)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.amountDue)}
                </td>
                <td className="sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3" />
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.vendorQuoted)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.variance)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.amountPayable)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.paidToVendor)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.dueToVendor)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {fmt(totals.margin)}
                </td>
                <td className="whitespace-nowrap sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3 text-right align-middle tabular-nums">
                  {totalMarginPercent != null ? `${totalMarginPercent.toFixed(1)}%` : "—"}
                </td>
                <td
                  colSpan={4}
                  className="sticky bottom-0 z-20 border-t bg-[var(--surface)] px-3"
                />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <Dialog
        open={!!commentRow}
        onOpenChange={(open) => {
          if (!open && !(commentRow && savingCommentIds.has(commentRow.id))) setCommentRow(null);
        }}
      >
        <DialogContent className="glass-panel max-w-xl rounded-3xl border-0 p-0">
          {commentRow && (
            <div className="grid gap-4 p-6">
              <DialogHeader className="pr-8">
                <DialogTitle className="text-xl">{commentRow.title}</DialogTitle>
                <DialogDescription>
                  {commentRow.jobNo} · {commentRow.location || "No location"}
                </DialogDescription>
              </DialogHeader>
              <div className="glass-field grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl p-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Progress</p>
                  <p className="font-medium">{commentRow.progress}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Engineer</p>
                  <p className="font-medium">{commentRow.engineer ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Client</p>
                  <p className="font-medium">{commentRow.clientName ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Quoted</p>
                  <p className="font-medium tabular-nums">{fmt(commentRow.quotedAmt)}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="work-comment" className="text-sm font-medium">
                  Comment
                </label>
                <Textarea
                  id="work-comment"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value.slice(0, COMMENT_MAX_LENGTH))}
                  maxLength={COMMENT_MAX_LENGTH}
                  rows={8}
                  placeholder="Write a comment…"
                  className="glass-field max-h-[40vh] resize-none rounded-2xl"
                />
                <p
                  className={`text-right text-xs tabular-nums ${
                    commentDraft.length >= COMMENT_MAX_LENGTH
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  {commentDraft.length} / {COMMENT_MAX_LENGTH}
                </p>
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setCommentRow(null)}
                  disabled={savingCommentIds.has(commentRow.id)}
                >
                  Cancel
                </Button>
                <Button
                  className="rounded-full"
                  onClick={() => void saveComment(commentRow.id, commentDraft)}
                  disabled={
                    savingCommentIds.has(commentRow.id) || commentDraft === commentRow.comment
                  }
                >
                  <Save className="mr-1 h-4 w-4" />
                  {savingCommentIds.has(commentRow.id) ? "Saving…" : "Save comment"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!holdRow}
        onOpenChange={(open) => {
          if (!open && !holdBusy) setHoldRow(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Put on hold — {holdRow?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="hold-reason" className="text-sm font-medium">
              Reason <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="hold-reason"
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
              placeholder="Why is this project on hold?"
              rows={4}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">
              The project keeps its stage. Stage changes are blocked until it is resumed.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHoldRow(null)} disabled={holdBusy}>
              Cancel
            </Button>
            <Button onClick={confirmHold} disabled={holdBusy || !holdReason.trim()}>
              {holdBusy ? "Saving..." : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!resumeRow}
        onOpenChange={(open) => {
          if (!open && !holdBusy) setResumeRow(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resume project — {resumeRow?.title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            The project continues from its current stage and the hold reason is cleared.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResumeRow(null)} disabled={holdBusy}>
              Cancel
            </Button>
            <Button onClick={confirmResume} disabled={holdBusy}>
              {holdBusy ? "Resuming..." : "Resume project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!editingId} onOpenChange={(open) => !open && setEditingId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Project title"
            />
            <select
              value={editService}
              onChange={(e) => setEditService(e.target.value as ServiceKey)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">Select service</option>
              {SERVICES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingId(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={savingEdit}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deletedProjectsOpen} onOpenChange={setDeletedProjectsOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Deleted projects</DialogTitle>
          </DialogHeader>
          {loadingDeletedProjects ? (
            <p className="text-sm text-muted-foreground">Loading deleted projects...</p>
          ) : deletedProjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">No deleted projects.</p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs">
                  <tr>
                    <th className="p-2">Project</th>
                    <th className="p-2">Job No.</th>
                    <th className="p-2">Location</th>
                    <th className="p-2">Deleted</th>
                    <th className="p-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deletedProjects.map((project) => (
                    <tr key={project.id} className="border-t">
                      <td className="p-2">{project.title}</td>
                      <td className="p-2">{project.job_number ?? "—"}</td>
                      <td className="p-2">{project.location ?? "—"}</td>
                      <td className="p-2 whitespace-nowrap">
                        {project.archived_at
                          ? new Date(project.archived_at).toLocaleDateString()
                          : "—"}
                      </td>
                      <td className="p-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          className="bg-emerald-600 text-white hover:bg-emerald-700"
                          onClick={() => restoreProject(project)}
                          disabled={restoringProjectId === project.id}
                        >
                          <FaUndo className="mr-1 h-3.5 w-3.5" />
                          {restoringProjectId === project.id ? "Restoring..." : "Restore"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={!!vendorRow} onOpenChange={(open) => !open && setVendorRow(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vendor cost — {vendorRow?.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="text-sm text-muted-foreground">Vendor</label>
              <select
                value={vendorPickId}
                onChange={(e) => setVendorPickId(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">Select vendor</option>
                {vendorOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-sm text-muted-foreground">Amount quoted by vendor</label>
              <Input
                type="number"
                value={vendorQuotedInput}
                onChange={(e) => setVendorQuotedInput(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground">
                Amount payable (final agreed amount)
              </label>
              <Input
                type="number"
                value={vendorPayableInput}
                onChange={(e) => setVendorPayableInput(e.target.value)}
                placeholder="Same as quoted if blank"
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground">Amount already paid to vendor</label>
              <Input
                type="number"
                value={vendorPaidInput}
                onChange={(e) => setVendorPaidInput(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVendorRow(null)} disabled={savingVendor}>
              Cancel
            </Button>
            <Button onClick={saveVendor} disabled={savingVendor}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
