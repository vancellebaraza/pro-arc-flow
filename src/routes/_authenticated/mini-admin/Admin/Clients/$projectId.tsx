
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import ApproveEvidenceDialog from "@/components/ApproveEvidenceDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { STATUS_LABEL, SERVICES, type ServiceKey } from "@/lib/services";
import { toast } from "sonner";
import { ArrowLeft, FileDown, MessageCircle, Check } from "lucide-react";
import { generateQuotationPdf } from "@/lib/pdf";
import WhatsAppButton from "@/components/WhatsAppButton";
import ProjectProgress, { inferReachedStatus } from "@/components/ProjectProgress";
import RejectedNotice from "@/components/RejectedNotice";
import { isRejectedProject, ON_HOLD_NOTICE } from "@/lib/projectState";
import OnHoldNotice from "@/components/OnHoldNotice";
import RejectProjectDialog from "@/components/RejectProjectDialog";
import DeleteProjectDialog from "@/components/DeleteProjectDialog";
import { getRolesCached, getUserCached } from "@/lib/auth-cache";

export const Route = createFileRoute("/_authenticated/mini-admin/Admin/Clients/$projectId")({  component: ProjectDetail,
});

interface Project {
  id: string;
  title: string;
  service: string;
  status: string;
  description: string | null;
  location: string | null;
  image_urls: string[];
  client_id: string;
  engineer_id: string | null;
  scheduled_date?: string | null;
  on_hold?: boolean | null;
  on_hold_reason?: string | null;
}
interface Quotation {
  id: string;
  vat_rate: number;
  subtotal: number;
  vat_amount: number;
  grand_total: number;
  status: string;
  notes: string | null;
  created_at: string;
  client_approved?: boolean | null;
}
interface Item {
  id: string;
  type: "item" | "subtitle";
  description: string;
  unit?: string | null;
  qty: number;
  unit_cost: number;
  amount: number;
  sort_order: number;
}
interface Inspection {
  id: string;
  stage: string;
  checklist: Array<{ item: string; pass: boolean; remark?: string }>;
  remarks: string | null;
  created_at: string;
}

function ProjectDetail() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [quote, setQuote] = useState<Quotation | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editService, setEditService] = useState<ServiceKey | "">("");
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    const { data: p } = await supabase
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .maybeSingle();
    setProject(p as Project | null);
    const { data: q } = await supabase
      .from("quotations")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .maybeSingle();
    setQuote(q as Quotation | null);
    if (q) {
      const { data: it } = await supabase
        .from("quotation_items")
        .select("*")
        .eq("quotation_id", q.id)
        .order("sort_order");
      setItems(
        ((it ?? []) as Array<{
          id: string;
          description: string;
          unit: string | null;
          qty: number;
          unit_cost: number;
          amount: number;
          sort_order: number;
        }>).map((item) => ({
          id: item.id,
          type: "item" as const,
          description: item.description,
          unit: item.unit,
          qty: Number(item.qty),
          unit_cost: Number(item.unit_cost),
          amount: Number(item.amount),
          sort_order: item.sort_order,
        })),
      );
    }
    const { data: ins } = await supabase
      .from("inspections")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });
    setInspections((ins ?? []) as unknown as Inspection[]);
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  // Redraw the progress bar when the tab is shown again (e.g. after an engineer saved a report).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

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

  useEffect(() => {
    if (project) {
      setEditTitle(project.title);
      setEditService(project.service as ServiceKey);
    }
  }, [project]);

  async function handleEditSave() {
    if (!project || !editTitle.trim() || !editService) return;

    setSavingEdit(true);
    try {
      const { error } = await supabase
        .from("projects")
        .update({ title: editTitle.trim(), service: editService })
        .eq("id", project.id);

      if (error) throw error;

      setProject((current) =>
        current ? { ...current, title: editTitle.trim(), service: editService } : current,
      );
      setEditOpen(false);
      toast.success("Project updated");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update project");
    } finally {
      setSavingEdit(false);
    }
  }

  async function downloadPdf() {
    if (!quote || !project) return;
    try {
      const labour = items.reduce((sum, it) => sum + Number(it.amount), 0);
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      await generateQuotationPdf(doc, {
        projectTitle: project.title,
        service: SERVICES.find((s) => s.key === project.service)?.label ?? project.service,
        location: project.location,
        quoteNo: quote.id.slice(0, 8).toUpperCase(),
        billTo: project.title,
        date: new Date(quote.created_at).toLocaleDateString(),
        items,
        labour,
        vatRate: Number(quote.vat_rate ?? 0),
        vatAmount: Number(quote.vat_amount ?? 0),
        subtotal: Number(quote.subtotal),
        grandTotal: Number(quote.grand_total),
        notes: quote.notes,
      });
      doc.save(`Quotation-${(quote.id.slice(0, 8).toUpperCase() || "draft").replace(/\W+/g, "_")}.pdf`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to generate PDF");
    }
  }

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  if (!project) return <div className="p-6 text-sm">Project not found.</div>;
  const rejected = isRejectedProject(project.status);
  const svc = SERVICES.find((s) => s.key === project.service);
  const waText = `FusionPro — Project: ${project.title} (${STATUS_LABEL[project.status] ?? project.status}). Reference: ${project.id.slice(0, 8)}`;

  return (
    <div className="max-w-4xl fade-in">
      <Link
        to="/mini-admin/Admin/Clients"
        className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4 mr-1" />
        Back
      </Link>
      <div className="mt-4 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{svc?.label}</span>·<span>{STATUS_LABEL[project.status] ?? project.status}</span>
          </div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight mt-1">
            {project.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{project.location}</p>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <>
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                Edit project
              </Button>
              <Dialog open={editOpen} onOpenChange={setEditOpen}>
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
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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
                    <Button variant="outline" onClick={() => setEditOpen(false)}>
                      Cancel
                    </Button>
                    <Button onClick={handleEditSave} disabled={savingEdit || !editTitle.trim()}>
                      {savingEdit ? "Saving..." : "Save"}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
          <DeleteProjectDialog
            projectId={project.id}
            projectTitle={project.title}
            onDeleted={() => navigate({ to: "/mini-admin/Admin/Clients" })}
          >
            <Button variant="destructive">Delete project</Button>
          </DeleteProjectDialog>
          <WhatsAppButton
            projectId={project.id}
            recipientRole="engineer"
            messageType="custom"
            customMessage={waText}
          />
        </div>
      </div>

      <ProjectProgress
        status={project.status}
        reachedStatus={inferReachedStatus({ project, quotation: quote, inspections })}
        onHold={project.on_hold === true && !rejected}
        className="mt-5"
      />
      {rejected && <RejectedNotice className="mt-4" />}
      {project.on_hold === true && !rejected && (
        <OnHoldNotice reason={project.on_hold_reason} className="mt-4" />
      )}
      <div className="mt-4 flex justify-end">
        <RejectProjectDialog
          projectId={project.id}
          projectStatus={project.status}
          quotationId={quote?.id ?? null}
          onRejected={load}
        />
      </div>

      {project.description && <p className="mt-5 text-sm leading-relaxed">{project.description}</p>}

      {project.image_urls.length > 0 && (
        <div className="mt-5 grid grid-cols-2 gap-3">
          {project.image_urls.map((u, i) => (
            <a
              key={i}
              href={u}
              target="_blank"
              rel="noreferrer"
              className="block rounded-md overflow-hidden border bg-card"
            >
              <img src={u} alt={`attachment ${i + 1}`} className="w-full h-40 object-cover" />
            </a>
          ))}
        </div>
      )}

      <section className="mt-5">
        <h2 className="font-display text-xl font-bold">Inspection reports</h2>
        {inspections.length === 0 ? (
          <p className="text-sm text-muted-foreground mt-2">No inspections yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {inspections.map((ins) => (
              <li key={ins.id} className="rounded-lg border bg-card p-4">
                <div className="flex justify-between text-sm">
                  <span className="font-medium capitalize">{ins.stage} inspection</span>
                  <span className="text-muted-foreground">
                    {new Date(ins.created_at).toLocaleDateString()}
                  </span>
                </div>
                {Array.isArray(ins.checklist) && ins.checklist.length > 0 && (
                  <ul className="mt-3 text-sm space-y-1">
                    {ins.checklist.map((c, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className={c.pass ? "text-green-700" : "text-destructive"}>
                          {c.pass ? "✓" : "✕"}
                        </span>
                        {c.item}
                        {c.remark && <span className="text-muted-foreground"> — {c.remark}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {ins.remarks && <p className="mt-2 text-sm text-muted-foreground">{ins.remarks}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Quotation</h2>
          {quote && (
            <Button variant="outline" size="sm" onClick={downloadPdf}>
              <FileDown className="h-4 w-4 mr-1" />
              Download PDF
            </Button>
          )}
        </div>
        {!quote ? (
          <p className="text-sm text-muted-foreground mt-2">No quotation yet.</p>
        ) : (
          <div className="mt-3 rounded-lg border bg-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left">
                <tr>
                  <th className="p-3">Description</th>
                  <th className="p-3 text-right">Qty</th>
                  <th className="p-3 text-right">Unit</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="border-t">
                    <td className="p-3">{it.description}</td>
                    <td className="p-3 text-right">{it.qty}</td>
                    <td className="p-3 text-right">{Number(it.unit_cost).toFixed(2)}</td>
                    <td className="p-3 text-right">{Number(it.amount).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t p-4 text-sm space-y-1 flex flex-col items-end">
              <div>
                Subtotal: <strong>{Number(quote.subtotal).toFixed(2)}</strong>
              </div>
              <div>
                VAT ({quote.vat_rate}%): <strong>{Number(quote.vat_amount).toFixed(2)}</strong>
              </div>
              <div className="text-base">
                Grand total: <strong>{Number(quote.grand_total).toFixed(2)}</strong>
              </div>
            </div>
            {quote.status === "sent" && !rejected && (
              <div className="border-t p-4 flex gap-2 justify-end">
                {project.on_hold === true ? (
                  <Button disabled title={ON_HOLD_NOTICE}>
                    Approve
                  </Button>
                ) : (
                  <ApproveEvidenceDialog quotationId={quote.id} projectId={project?.id ?? ""} onApproved={load} />
                )}
              </div>
            )}
            {(quote.status !== "sent" || rejected) && (
              <div className="border-t p-3 text-sm text-muted-foreground text-right capitalize">
                Status: {rejected ? "rejected" : quote.status}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
