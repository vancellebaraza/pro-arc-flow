import { createFileRoute, Link } from "@tanstack/react-router";
import { validateProjectSearch } from "@/lib/projectSearch";
import { useEffect, useState, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { errorMessage } from "@/lib/errorMessage";
import { ON_HOLD_NOTICE } from "@/lib/projectState";
import { Button } from "@/components/ui/button";
import WorkDataSheet from "@/components/WorkDataSheet";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import ProjectCommentSummary from "@/components/ProjectCommentSummary";
import QuotationDecision from "@/components/QuotationDecision";
import QuotationDetailsDialog from "@/components/QuotationDetailsDialog";
import WorksheetDetailsDialog from "@/components/WorksheetDetailsDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { STATUS_LABEL, SERVICES, type ServiceKey } from "@/lib/services";
import { downloadCsv } from "@/lib/pdf";
import { exportHistoricalProjectsPdf } from "@/lib/historicalProjects";
import { toast } from "sonner";
import { FileDown, Check, Calendar, Trash2 } from "lucide-react";
import DeleteProjectDialog from "@/components/DeleteProjectDialog";
import { getRolesCached, getUserCached } from "@/lib/auth-cache";

export const Route = createFileRoute("/_authenticated/admin/")({
  validateSearch: validateProjectSearch,
  component: AdminHome,
});

interface Row {
  id: string;
  title: string;
  service: string;
  status: string;
  location: string | null;
  client_id: string;
  client_name: string | null;
  engineer_id: string | null;
  engineer_name: string | null;
  scheduled_date: string | null;
  scheduled_end_date: string | null;
  on_hold?: boolean | null;
  created_at: string;
  job_number: string | null;
  quoted_amount: number | null;
  vendor_cost: number;
  payment_status: string | null;
  work_comment: string | null;
}

interface PendingVendorAssignmentRow {
  id: string;
  project_id: string;
  project: { title: string };
  vendor: { name: string; category: string };
  created_at: string;
}

interface QuotationRow {
  project_id: string;
  grand_total: number;
  payment_status: string;
  created_at: string;
}

interface ProjectQueryRow {
  id: string;
  title: string;
  service: string;
  status: string;
  location: string | null;
  scheduled_date: string | null;
  scheduled_end_date: string | null;
  created_at: string;
  job_number: string | null;
  client_id: string;
  engineer_id: string | null;
  work_comment: string | null;
  quotations?: QuotationRow[];
}

interface ProfileRow {
  id: string;
  full_name: string | null;
}

interface VendorCostRow {
  project_id: string;
  cost: number | null;
}

function formatScheduleDate(value: string | null) {
  if (!value) return "—";

  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;

  return parsed.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

function renderScheduleDisplay(startDate: string | null, endDate: string | null) {
  const startLabel = formatScheduleDate(startDate);
  const endLabel = formatScheduleDate(endDate);

  if (startLabel === "—" && endLabel === "—") {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <div className="flex flex-col gap-1">
      <span>{startLabel === "—" ? "Start: —" : `Start: ${startLabel}`}</span>
      <span className="text-muted-foreground">
        {endLabel === "—" ? "End: —" : `End: ${endLabel}`}
      </span>
    </div>
  );
}

type PendingQuote = {
  id: string;
  project_id: string;
  grand_total: number;
  status: string;
  project: { title: string; status?: string | null; archived?: boolean | null; on_hold?: boolean | null } | null;
};

type DashboardData = {
  rows: Row[];
  pendingQuotes: PendingQuote[];
  pendingVendorAssignments: PendingVendorAssignmentRow[];
};

const DASHBOARD_KEY = ["admin-dashboard"] as const;
const NO_ROWS: Row[] = [];
const NO_QUOTES: PendingQuote[] = [];
const NO_ASSIGNMENTS: PendingVendorAssignmentRow[] = [];

function AdminHome() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [completionFilter, setCompletionFilter] = useState<"all" | "completed" | "not_completed">(
    "all",
  );
  const [paymentFilter, setPaymentFilter] = useState<"all" | "paid" | "partial" | "unpaid">("all");
  const [canManage, setCanManage] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editService, setEditService] = useState<ServiceKey | "">("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Cached copy is shown straight away when coming back to the page and is always
  // refreshed on mount, so edits made on other pages still show up.
  const { data: dashboard, refetch } = useQuery<DashboardData>({
    queryKey: DASHBOARD_KEY,
    staleTime: 30_000,
    refetchOnMount: "always",
    queryFn: async () => {
      // The independent queries run in parallel; only the profile lookup needs the project rows.
      const [
        { data },
        { data: vendorCosts },
        { data: q },
        { data: assignments, error: assignmentsError },
      ] = await Promise.all([
        supabase
          .from("projects")
          .select(
            `id,title,service,status,location,scheduled_date,scheduled_end_date,created_at,job_number,client_id,engineer_id,work_comment,on_hold,quotations(project_id,grand_total,payment_status,created_at)`,
          )
          .eq("archived", false)
          .order("created_at", { ascending: false }),
        supabase.from("project_vendor_assignments").select("project_id,cost"),
        supabase
          .from("quotations")
          .select("id,project_id,grand_total,status, project:projects(title,status,archived,on_hold)")
          .eq("status", "sent"),
        supabase
          .from("project_vendor_assignments")
          .select(
            "id,project_id,status,created_at, project:projects(title), vendor:vendors(name, category)",
          )
          .eq("status", "pending_approval")
          .order("created_at", { ascending: false }),
      ]);

      const projectRows = (data ?? []) as ProjectQueryRow[];

      const profileIds = Array.from(
        new Set(
          projectRows.flatMap((row: ProjectQueryRow) =>
            [row.client_id, row.engineer_id].filter(Boolean),
          ),
        ),
      ) as string[];

      const { data: profiles } = profileIds.length
        ? await supabase
            .from("profiles")
            .select("id,full_name")
            .in("id", profileIds as string[])
        : { data: [] as ProfileRow[] };

      const profileMap = (profiles ?? []).reduce<Record<string, string>>((map, profile) => {
        map[(profile as ProfileRow).id] = (profile as ProfileRow).full_name ?? "";
        return map;
      }, {});

      const rowsWithAggregates = projectRows.map((row: ProjectQueryRow) => {
        const projectQuotations = Array.isArray(row.quotations) ? row.quotations : [];
        const latestQuotation = projectQuotations.sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )[0];
        return {
          ...row,
          client_name: profileMap[row.client_id] ?? null,
          engineer_name: row.engineer_id ? (profileMap[row.engineer_id] ?? null) : null,
          quoted_amount: latestQuotation?.grand_total ?? null,
          payment_status: latestQuotation?.payment_status ?? null,
          vendor_cost: 0,
        } as Row;
      });

      const vendorCostMap = (vendorCosts ?? []).reduce<Record<string, number>>(
        (map, assignment: VendorCostRow) => {
          map[assignment.project_id] =
            (map[assignment.project_id] ?? 0) + Number(assignment.cost ?? 0);
          return map;
        },
        {},
      );

      let pendingVendorAssignments =
        queryClient.getQueryData<DashboardData>(DASHBOARD_KEY)?.pendingVendorAssignments ??
        NO_ASSIGNMENTS;
      if (assignmentsError) {
        toast.error(assignmentsError.message);
      } else {
        pendingVendorAssignments = (assignments ?? []) as PendingVendorAssignmentRow[];
      }

      return {
        rows: rowsWithAggregates.map((row) => ({
          ...row,
          vendor_cost: vendorCostMap[row.id] ?? 0,
        })),
        pendingQuotes: ((q ?? []) as PendingQuote[]).filter(
          (quote) => quote.project?.status !== "rejected" && quote.project?.archived !== true,
        ),
        pendingVendorAssignments,
      };
    },
  });
  const rows = dashboard?.rows ?? NO_ROWS;
  const pendingQuotes = dashboard?.pendingQuotes ?? NO_QUOTES;
  const pendingVendorAssignments = dashboard?.pendingVendorAssignments ?? NO_ASSIGNMENTS;
  const setRows = useCallback(
    (update: (current: Row[]) => Row[]) => {
      queryClient.setQueryData<DashboardData>(DASHBOARD_KEY, (current) =>
        current ? { ...current, rows: update(current.rows) } : current,
      );
    },
    [queryClient],
  );
  const load = useCallback(async () => {
    await refetch();
  }, [refetch]);

  useEffect(() => {
    let mounted = true;

    async function loadRoles() {
      const { data: userData, error } = await getUserCached();
      if (!mounted || error || !userData.user) return;

      const roleNames = await getRolesCached(userData.user.id);

      if (!mounted || !roleNames) return;

      const isManageRole = roleNames.some((role) => role === "admin" || role === "mini_admin");
      setCanManage(isManageRole);
    }

    loadRoles();
    return () => {
      mounted = false;
    };
  }, []);

  async function approveQuote(qid: string, pid: string) {
    // Project first: if it fails, the quotation is left untouched.
    const { error: projectError } = await supabase
      .from("projects")
      .update({ status: "approved" })
      .eq("id", pid);
    if (projectError) return toast.error(errorMessage(projectError, "Could not approve the quotation"));
    const { error: quoteError } = await supabase
      .from("quotations")
      .update({ status: "approved" })
      .eq("id", qid);
    if (quoteError) {
      await load();
      return toast.error(errorMessage(quoteError, "Could not approve the quotation"));
    }
    toast.success("Quotation approved");
    await load();
  }

  function handleDeleted(projectId: string) {
    setRows((current) => current.filter((row) => row.id !== projectId));
  }

  function openEditDialog(project: Row) {
    setEditingProjectId(project.id);
    setEditTitle(project.title);
    setEditService(project.service as ServiceKey);
  }

  async function saveProjectEdit() {
    if (!editingProjectId || !editTitle.trim() || !editService) return;

    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from("projects")
        .update({ title: editTitle.trim(), service: editService })
        .eq("id", editingProjectId);

      if (error) throw error;

      setRows((current) =>
        current.map((row) =>
          row.id === editingProjectId
            ? { ...row, title: editTitle.trim(), service: editService }
            : row,
        ),
      );
      setEditingProjectId(null);
      setEditTitle("");
      setEditService("");
      toast.success("Project updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update project");
    } finally {
      setSavingEdit(false);
    }
  }

  async function schedule(p: Row) {
    if (p.status === "rejected") {
      toast.error("This project was rejected and is closed.");
      return;
    }
    if (p.on_hold) {
      toast.error(ON_HOLD_NOTICE);
      return;
    }
    const startDate = window.prompt("Schedule start date (YYYY-MM-DD)", p.scheduled_date ?? "");
    if (startDate === null) return;

    const endDate = window.prompt("Schedule end date (YYYY-MM-DD)", p.scheduled_end_date ?? "");
    if (endDate === null) return;

    const { error } = await supabase
      .from("projects")
      .update({
        scheduled_date: startDate.trim() || null,
        scheduled_end_date: endDate.trim() || null,
        status: "scheduled",
      })
      .eq("id", p.id);
    if (error) return toast.error(errorMessage(error, "Could not update the schedule"));
    toast.success("Schedule updated");
    await load();
  }

  async function updateVendorAssignmentStatus(id: string, status: "approved" | "rejected") {
    const { error } = await supabase
      .from("project_vendor_assignments")
      .update({ status })
      .eq("id", id);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success(`Vendor assignment ${status}`);
    load();
  }

  function exportSheet() {
    const data = rows.map((r) => ({
      id: r.id.slice(0, 8),
      job_number: r.job_number ?? "",
      title: r.title,
      client_name: r.client_name ?? "",
      engineer_name: r.engineer_name ?? "",
      service: r.service,
      status: r.status,
      payment_status: r.payment_status ?? "",
      quoted_amount: r.quoted_amount ?? 0,
      vendor_cost: r.vendor_cost,
      gross_margin_amount:
        r.quoted_amount != null ? Number((r.quoted_amount - r.vendor_cost).toFixed(2)) : 0,
      gross_margin_percent: r.quoted_amount
        ? Number((((r.quoted_amount - r.vendor_cost) / r.quoted_amount) * 100).toFixed(1))
        : "—",
      location: r.location ?? "",
      scheduled_date: r.scheduled_date ?? "",
      scheduled_end_date: r.scheduled_end_date ?? "",
      created_at: r.created_at,
    }));
    downloadCsv(`fusionpro-work-data-sheet-${Date.now()}.csv`, data);
  }

  async function exportPdf() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    const date = new Date().toISOString().slice(0, 10);

    doc.setFontSize(16);
    doc.text("FusionPro Work Data Sheet", 14, 20);
    doc.setFontSize(9);
    doc.text(`Export date: ${date}`, 14, 26);

    const { default: autoTable } = await import("jspdf-autotable");
    autoTable(doc, {
      startY: 34,
      head: [
        [
          "Job #",
          "Title",
          "Client",
          "Engineer",
          "Service",
          "Status",
          "Payment",
          "Quoted",
          "Vendor Cost",
          "Gross %",
          "Completion",
          "Scheduled",
        ],
      ],
      body: filtered.map((r) => [
        r.job_number ?? "—",
        r.title,
        r.client_name ?? "—",
        r.engineer_name ?? "—",
        SERVICES.find((s) => s.key === r.service)?.label ?? r.service,
        STATUS_LABEL[r.status] ?? r.status,
        r.payment_status ?? "unpaid",
        r.quoted_amount != null ? r.quoted_amount.toFixed(2) : "—",
        r.vendor_cost.toFixed(2),
        r.quoted_amount
          ? `${(((r.quoted_amount - r.vendor_cost) / r.quoted_amount) * 100).toFixed(1)}%`
          : "—",
        STATUS_LABEL[r.status] ?? r.status,
        [r.scheduled_date, r.scheduled_end_date].filter((value) => value).join(" – ") || "—",
      ]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [30, 30, 30] },
      columnStyles: { 7: { halign: "right" }, 8: { halign: "right" }, 9: { halign: "right" } },
      theme: "striped",
      margin: { left: 14, right: 14 },
    });

    doc.save(`fusionpro-work-data-sheet-${date}.pdf`);
  }

  const filtered = rows.filter((r) => {
    const normalizedFilter = filter.trim().toLowerCase();
    const matchesText =
      !normalizedFilter ||
      r.title.toLowerCase().includes(normalizedFilter) ||
      r.service.toLowerCase().includes(normalizedFilter) ||
      (r.job_number ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.client_name ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.engineer_name ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.payment_status ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.location ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.scheduled_date ?? "").toLowerCase().includes(normalizedFilter) ||
      (r.scheduled_end_date ?? "").toLowerCase().includes(normalizedFilter) ||
      String(r.quoted_amount ?? "").includes(normalizedFilter) ||
      String(r.vendor_cost).includes(normalizedFilter);

    const matchesService = serviceFilter === "all" || r.service === serviceFilter;
    const matchesCompletion =
      completionFilter === "all" ||
      (completionFilter === "completed" ? r.status === "completed" : r.status !== "completed");
    const matchesPayment =
      paymentFilter === "all" || (r.payment_status ?? "unpaid").toLowerCase() === paymentFilter;

    return matchesText && matchesService && matchesCompletion && matchesPayment;
  });

  return (
    <div className="fade-in space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">Admin overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Approve quotations, manage vendors, schedule work, export reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/vendors">Vendor management</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/admin/todos">Staff To Do List</Link>
          </Button>
          <Button variant="outline" onClick={exportSheet}>
            <FileDown className="h-4 w-4 mr-1" />
            Export Work Data Sheet (CSV)
          </Button>
          <Button variant="outline" onClick={exportPdf}>
            <FileDown className="h-4 w-4 mr-1" />
            Export Work Data Sheet (PDF)
          </Button>
          <Button variant="outline" onClick={exportHistoricalProjectsPdf}>
            <FileDown className="h-4 w-4 mr-1" />
            Export Historical Projects (PDF)
          </Button>
        </div>
      </div>

      <Dialog
        open={Boolean(editingProjectId)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingProjectId(null);
            setEditTitle("");
            setEditService("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
            <DialogDescription>Update the project title and service.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">Title</label>
              <Input
                value={editTitle}
                onChange={(event) => setEditTitle(event.target.value)}
                placeholder="Project title"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Service</label>
              <select
                value={editService}
                onChange={(event) => setEditService(event.target.value as ServiceKey)}
                className="flex h-10 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {SERVICES.map((service) => (
                  <option key={service.key} value={service.key}>
                    {service.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditingProjectId(null)}>
              Cancel
            </Button>
            <Button onClick={saveProjectEdit} disabled={savingEdit || !editTitle.trim()}>
              {savingEdit ? "Saving..." : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="grid gap-5 md:grid-cols-2">
        {[{ label: "Total projects", value: rows.length }].map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-5">
            <div className="text-sm text-muted-foreground">{s.label}</div>
            <div className="font-display mt-1 text-[2rem] font-bold leading-tight">{s.value}</div>
          </div>
        ))}
        <ProjectCommentSummary projects={rows} />
      </div>

      {pendingQuotes.length > 0 && (
        <CollapsibleSection
          className="mt-5"
          title="Quotations pending approval"
          count={pendingQuotes.length}
          storageKey="admin-dashboard:pending-quotations"
        >
          <ul className="rounded-xl border bg-card divide-y">
            {pendingQuotes.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="truncate font-medium">{q.project?.title ?? "—"}</div>
                    {q.project?.on_hold && (
                      <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 text-xs font-semibold text-amber-900">
                        On hold
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    Total: {Number(q.grand_total).toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <QuotationDetailsDialog quotationId={q.id} projectTitle={q.project?.title} />
                  <WorksheetDetailsDialog
                    projectId={q.project_id}
                    projectTitle={q.project?.title}
                  />
                  <QuotationDecision
                    quotationId={q.id}
                    projectId={q.project_id}
                    projectStatus={q.project?.status}
                    onHold={q.project?.on_hold === true}
                    onDecided={load}
                  />
                </div>
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      )}

      {pendingVendorAssignments.length > 0 && (
        <section className="mt-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold">
                Vendor assignments pending approval
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Review vendor requests submitted by engineers.
              </p>
            </div>
            <Link
              to="/admin/vendors"
              className="text-sm text-primary underline hover:text-primary/80"
            >
              Manage vendors
            </Link>
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pendingVendorAssignments.map((assignment) => (
                  <TableRow key={assignment.id}>
                    <TableCell>{assignment.project?.title ?? "—"}</TableCell>
                    <TableCell>{assignment.vendor?.name ?? "—"}</TableCell>
                    <TableCell>{assignment.vendor?.category ?? "—"}</TableCell>
                    <TableCell>{new Date(assignment.created_at).toLocaleString()}</TableCell>
                    <TableCell className="text-right gap-2 flex justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => updateVendorAssignmentStatus(assignment.id, "rejected")}
                      >
                        Reject
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => updateVendorAssignmentStatus(assignment.id, "approved")}
                      >
                        Approve
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}
      <WorkDataSheet
        onCommentChange={(projectId, workComment) =>
          setRows((current) =>
            current.map((row) =>
              row.id === projectId ? { ...row, work_comment: workComment } : row,
            ),
          )
        }
      />
    </div>
  );
}
