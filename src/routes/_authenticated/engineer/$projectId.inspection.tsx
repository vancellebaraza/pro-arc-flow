import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SignaturePad from "@/components/SignaturePad";
import { SERVICES } from "@/lib/services";
import { generateInspectionPdf, hasDuringPhotos } from "@/lib/pdf";
import IncludeDuringToggle from "@/components/IncludeDuringToggle";
import { INSPECTION_STAGES, inspectionStageBlockedReason } from "@/lib/inspectionStages";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { errorMessage } from "@/lib/errorMessage";
import { ArrowLeft, Plus, Trash2, Save, FileDown, UploadCloud, CheckCircle2, Loader2 } from "lucide-react";
import { getUserCached } from "@/lib/auth-cache";
import RejectedNotice from "@/components/RejectedNotice";
import { isRejectedProject, ON_HOLD_NOTICE } from "@/lib/projectState";
import OnHoldNotice from "@/components/OnHoldNotice";

export const Route = createFileRoute("/_authenticated/engineer/$projectId/inspection")({
  component: InspectionPage,
});

interface ChecklistRow {
  item: string;
  remark: string;
  pass: boolean;
}
interface PhotoRow {
  before: string;
  during: string;
  after: string;
}

function InspectionPage() {
  const { projectId } = Route.useParams();
  const [projectTitle, setProjectTitle] = useState("");
  const [projectLocation, setProjectLocation] = useState("");
  const [projectService, setProjectService] = useState("");

  const [workCategory, setWorkCategory] = useState<string>("electrical");
  const [clientName, setClientName] = useState("");
  const [inspectionDate, setInspectionDate] = useState(new Date().toISOString().slice(0, 10));
  const [inspectorName, setInspectorName] = useState("");
  const [technician, setTechnician] = useState("");
  const [checklist, setChecklist] = useState<ChecklistRow[]>([
    { item: "Site safety verified", remark: "", pass: true },
    { item: "Scope matches request", remark: "", pass: true },
    { item: "Materials available", remark: "", pass: true },
    { item: "Access confirmed", remark: "", pass: true },
  ]);
  const [photos, setPhotos] = useState<PhotoRow[]>([{ before: "", during: "", after: "" }]);
  const [sigClient, setSigClient] = useState("");
  const [sigInspector, setSigInspector] = useState("");
  const [sigTechnician, setSigTechnician] = useState("");
  const [remarks, setRemarks] = useState("");
  const [stage, setStage] = useState("initial");
  // null = follow the default (on only when During has photos); set once the user flips it
  const [duringPref, setDuringPref] = useState<boolean | null>(null);
  const includeDuring = duringPref ?? hasDuringPhotos(photos);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [inspectionId, setInspectionId] = useState<string | null>(null);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [projectLoaded, setProjectLoaded] = useState(false);
  // Only the newest load may fill the form; the first one may carry over another stage's report.
  const loadSeq = useRef(0);
  const firstLoad = useRef(true);
  const [projectStatus, setProjectStatus] = useState<string | null>(null);
  const [projectOnHold, setProjectOnHold] = useState(false);
  const [projectHoldReason, setProjectHoldReason] = useState<string | null>(null);
  const [savedStages, setSavedStages] = useState<string[]>([]);

  const load = useCallback(async () => {
    const { data: p } = await supabase
      .from("projects")
      .select("title,location,service,status,on_hold,on_hold_reason")
      .eq("id", projectId)
      .maybeSingle();
    if (p) {
      setProjectStatus(p.status);
      setProjectOnHold((p as any).on_hold === true);
      setProjectHoldReason((p as any).on_hold_reason ?? null);
      setStage((cur) =>
        cur === "initial" && (p.status === "scheduled" || p.status === "in_progress") ? "during" : cur,
      );
      setProjectTitle(p.title);
      setProjectLocation(p.location ?? "");
      setProjectService(p.service);
      setWorkCategory(p.service);
    }
    setProjectLoaded(true);
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  // reload saved inspection when stage changes
  useEffect(() => {
    if (!projectLoaded) return;
    setDuringPref(null);
    loadInspectionForStage(stage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, projectId, projectLoaded]);

  async function refreshProjectState() {
    const { data: p } = await supabase
      .from("projects")
      .select("status,on_hold,on_hold_reason")
      .eq("id", projectId)
      .maybeSingle();
    if (p) {
      setProjectStatus(p.status);
      setProjectOnHold((p as any).on_hold === true);
      setProjectHoldReason((p as any).on_hold_reason ?? null);
    }
    const { data: rows } = await supabase.from("inspections").select("stage").eq("project_id", projectId);
    setSavedStages(Array.from(new Set((rows ?? []).map((r) => r.stage as string))));
  }
  useEffect(() => {
    refreshProjectState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const stageBlocked = savedStages.includes(stage) ? null : inspectionStageBlockedReason(stage, projectStatus);

  async function uploadImage(file: File): Promise<string> {
    const { data: u } = await getUserCached();
    if (!u.user) throw new Error("Not signed in");
    const path = `${u.user.id}/insp/${projectId}/${Date.now()}-${file.name}`;
    const { error: uploadError } = await supabase.storage.from("project-images").upload(path, file);
    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from("project-images").getPublicUrl(path);
    return data.publicUrl;
  }

  async function loadInspectionForStage(stageToLoad: string) {
    const seq = ++loadSeq.current;
    setLoadingSaved(true);
    setInspectionId(null);
    try {
      const { data: rows, error } = await supabase
        .from("inspections")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false });
      if (seq !== loadSeq.current) return;

      if (error) throw error;
      const saved = rows?.find((x) => x.stage === stageToLoad);
      // On opening the page, start a stage with no report of its own from the latest one.
      const row = saved ?? (firstLoad.current ? rows?.[0] : undefined);
      firstLoad.current = false;
      if (row) {
        setInspectionId(saved?.id ?? null);
        // populate fields
        const r: any = row;
        const loadedChecklist = Array.isArray(r.checklist) ? r.checklist : r.checklist ?? [];
        setChecklist(
          (loadedChecklist as any[]).map((c) => ({ item: c.item ?? "", remark: c.remark ?? "", pass: c.pass ?? false })),
        );
        setPhotos((r.photo_evidence as any) ?? [{ before: "", during: "", after: "" }]);
        setSigClient((r.signatures as any)?.client_name ?? "");
        setSigInspector((r.signatures as any)?.inspector_name ?? "");
        setSigTechnician((r.signatures as any)?.technician_name ?? "");
        setRemarks(r.remarks ?? "");
        const meta = (r.meta as any) ?? {};
        setWorkCategory(meta.work_category ?? meta.work_category ?? workCategory);
        setClientName(meta.client_name ?? "");
        setInspectionDate(meta.inspection_date ?? inspectionDate);
        setInspectorName(meta.inspector_name ?? "");
        setTechnician(meta.technician ?? "");
      } else {
        // leave existing defaults
        setInspectionId(null);
      }
    } catch (e) {
      console.error("loadInspectionForStage error", e);
    } finally {
      if (seq === loadSeq.current) setLoadingSaved(false);
    }
  }

  async function pickFile(field: keyof PhotoRow, idx: number) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) {
        console.log("pickFile: no file selected", field, idx);
        return;
      }
      try {
        const url = await uploadImage(f);
        console.log("pickFile uploaded image", { field, idx, fileName: f.name, url });
        setPhotos((arr) => {
          const next = arr.map((p, i) => (i === idx ? { ...p, [field]: url } : p));
          console.log("pickFile updated photos", next);
          return next;
        });
        toast.success("Image uploaded");
      } catch (e) {
        console.error("pickFile upload failed", e);
        toast.error(errorMessage(e, "Upload failed"));
      }
    };
    input.click();
  }

  async function deleteImage(field: keyof PhotoRow, idx: number) {
    const url = photos[idx]?.[field];
    if (!url) return;

    try {
      const marker = "/storage/v1/object/public/project-images/";
      const markerIndex = url.indexOf(marker);
      if (markerIndex !== -1) {
        const path = decodeURIComponent(url.slice(markerIndex + marker.length));
        const { error } = await supabase.storage.from("project-images").remove([path]);
        if (error) throw error;
      }

      setPhotos((arr) => arr.map((photo, photoIndex) => (photoIndex === idx ? { ...photo, [field]: "" } : photo)));
      toast.success("Image deleted");
    } catch (e) {
      toast.error(errorMessage(e, "Unable to delete image"));
    }
  }

  function reportRow(engineerId: string) {
    return {
      project_id: projectId,
      engineer_id: engineerId,
      checklist: checklist.map((c) => ({ item: c.item, pass: c.pass, remark: c.remark })) as unknown as Json,
      remarks,
      meta: {
        work_category: workCategory,
        client_name: clientName,
        inspection_date: inspectionDate,
        inspector_name: inspectorName,
        technician,
      } as unknown as Json,
      photo_evidence: photos as unknown as Json,
      signatures: {
        client_name: sigClient,
        inspector_name: sigInspector,
        technician_name: sigTechnician,
      } as unknown as Json,
      image_urls: photos.flatMap((p) => [p.before, p.during, p.after].filter(Boolean)),
    };
  }

  // A scheduled project with During photos needs a 'during' report to show In Progress.
  async function startWorkIfScheduled(engineerId: string) {
    if (projectStatus !== "scheduled" || !hasDuringPhotos(photos)) return;
    const { error } = await supabase.from("inspections").insert({ ...reportRow(engineerId), stage: "during" });
    if (error) throw error;
  }

  async function completeWork() {
    if (projectOnHold) {
      toast.error(ON_HOLD_NOTICE);
      return;
    }
    setSaving(true);
    try {
      const { data: u } = await getUserCached();
      if (!u.user) throw new Error("Not signed in");
      await startWorkIfScheduled(u.user.id);
      const { error } = await supabase.from("inspections").insert({ ...reportRow(u.user.id), stage: "final" });
      if (error) throw error;
      setStage("final");
      await refreshProjectState();
      // The stage may already have been Final, so read the new row's id explicitly.
      await loadInspectionForStage("final");
      window.dispatchEvent(new Event("fusionpro:project-changed"));
      toast.success("Project marked completed");
    } catch (e) {
      toast.error(errorMessage(e, "Could not complete the project"));
      await refreshProjectState();
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (projectOnHold) {
      toast.error(ON_HOLD_NOTICE);
      return;
    }
    if (!inspectionId && stageBlocked) {
      toast.error(stageBlocked);
      return;
    }
    setSaving(true);
    try {
      const { data: u } = await getUserCached();
      if (!u.user) throw new Error("Not signed in");
      // Saving a new During report already does this.
      if (!(stage === "during" && !inspectionId)) await startWorkIfScheduled(u.user.id);
      let error = null;
      if (inspectionId) {
        const { project_id: _project, ...changes } = reportRow(u.user.id);
        const res = await supabase.from("inspections").update(changes).eq("id", inspectionId);
        error = (res as any).error;
      } else {
        const res = await supabase
          .from("inspections")
          .insert({ ...reportRow(u.user.id), stage })
          .select("id")
          .maybeSingle();
        if ((res as any).error) {
          error = (res as any).error;
        } else {
          try {
            const newId = (res as any).data?.id ?? ((res as any)[0]?.id ?? null);
            if (newId) setInspectionId(newId);
          } catch (e) {
            // ignore
          }
        }
      }
      if (error) throw error;
      // The database moves the project on for During work (to in progress) and Final
      // (to completed). Only the first Initial report moves a new request to Scope of Work.
      if (stage === "initial" && !inspectionId && projectStatus === "requested") {
        const { error: statusError } = await supabase
          .from("projects")
          .update({ status: "inspected" as const })
          .eq("id", projectId);
        if (statusError) throw statusError;
      }
      await refreshProjectState();
      window.dispatchEvent(new Event("fusionpro:project-changed"));
      toast.success("Inspection saved");
    } catch (e) {
      toast.error(errorMessage(e, "Save failed"));
    } finally {
      setSaving(false);
    }
  }

  async function exportPdf() {
    console.log("Photos state:", photos);
    console.log("Exporting inspection PDF with photoEvidence:", JSON.stringify(photos, null, 2));
    console.log(
      "Exporting inspection PDF photoEvidence summary:",
      photos.map((p) => ({ before: p.before?.slice(0, 80), during: p.during?.slice(0, 80), after: p.after?.slice(0, 80) })),
    );
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    await generateInspectionPdf(doc,{
      workCategory: SERVICES.find((s) => s.key === workCategory)?.label ?? workCategory,
      projectName: projectTitle,
      clientName,
      siteLocation: projectLocation,
      inspectionDate,
      inspectorName,
      technician,
      checklist: checklist.map((c) => ({ item: c.item, remark: c.remark, pass: c.pass })),
      photoEvidence: photos,
      includeDuring,
      signatures: {
        client_name: sigClient,
        inspector_name: sigInspector,
        technician_name: sigTechnician,
      },
      
    });
    doc.save(`${projectTitle}-Inspection-Report.pdf`);
  }

  // The checklist rows default to PASS, so it only counts once a report has been saved.
  const checklistComplete =
    savedStages.length > 0 && checklist.length > 0 && checklist.every((c) => c.pass && c.item.trim());
  const canComplete =
    (projectStatus === "scheduled" || projectStatus === "in_progress") &&
    !loadingSaved &&
    (photos.some((p) => p.after) || checklistComplete);

  if (isRejectedProject(projectStatus)) {
    return (
      <div className="fade-in pb-24">
        <Link
          to="/engineer/$projectId"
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
        to="/engineer/$projectId"
        params={{ projectId }}
        className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4 mr-1" />
        Back to project
      </Link>
      <h1 className="font-display text-[1.75rem] font-bold leading-tight mt-3">Inspection Report</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Complete the checklist, photo evidence and sign-off.
      </p>
      {projectOnHold && <OnHoldNotice reason={projectHoldReason} className="mt-4" />}

      <section className="mt-5 grid md:grid-cols-2 gap-4">
        <div>
          <Label>Work Category</Label>
          <select
            value={workCategory}
            onChange={(e) => setWorkCategory(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {SERVICES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>Project Name</Label>
          <Input value={projectTitle} readOnly />
        </div>
        <div>
          <Label>Client Name</Label>
          <Input
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Client full name"
          />
        </div>
        <div>
          <Label>Site Location</Label>
          <Input value={projectLocation} onChange={(e) => setProjectLocation(e.target.value)} />
        </div>
        <div>
          <Label>Inspection Date</Label>
          <Input
            type="date"
            value={inspectionDate}
            onChange={(e) => setInspectionDate(e.target.value)}
          />
        </div>
        <div>
          <Label>Inspector Name</Label>
          <Input value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} />
        </div>
        <div>
          <Label>Technician</Label>
          <Input value={technician} onChange={(e) => setTechnician(e.target.value)} />
        </div>
        <div>
          <Label>Stage</Label>
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {INSPECTION_STAGES.map((s) => (
              <option
                key={s.value}
                value={s.value}
                disabled={!savedStages.includes(s.value) && !!inspectionStageBlockedReason(s.value, projectStatus)}
              >
                {s.label}
              </option>
            ))}
          </select>
          {stageBlocked && <p className="mt-1 text-sm text-destructive">{stageBlocked}</p>}
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Inspection Checklist</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setChecklist((a) => [...a, { item: "", remark: "", pass: true }])}
          >
            <Plus className="h-4 w-4 mr-1" />
            Add row
          </Button>
        </div>
        <div className="mt-3 overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left">
              <tr>
                <th className="p-2 w-1/3">Work Item</th>
                <th className="p-2">Remarks</th>
                <th className="p-2 w-32 text-center">Status</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {checklist.map((c, i) => (
                <tr key={i} className="border-t align-top">
                  <td className="p-1">
                    <Input
                      value={c.item}
                      onChange={(e) =>
                        setChecklist((a) =>
                          a.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)),
                        )
                      }
                    />
                  </td>
                  <td className="p-1">
                    <Input
                      value={c.remark}
                      onChange={(e) =>
                        setChecklist((a) =>
                          a.map((x, j) => (j === i ? { ...x, remark: e.target.value } : x)),
                        )
                      }
                    />
                  </td>
                  <td className="p-1 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setChecklist((a) =>
                          a.map((x, j) => (j === i ? { ...x, pass: !x.pass } : x)),
                        )
                      }
                      className={`rounded px-3 py-1 text-xs font-medium ${c.pass ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}
                    >
                      {c.pass ? "PASS" : "FAIL"}
                    </button>
                  </td>
                  <td className="p-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setChecklist((a) => a.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">Photo Evidence</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPhotos((a) => [...a, { before: "", during: "", after: "" }])}
          >
            <Plus className="h-4 w-4 mr-1" />
            Add row
          </Button>
        </div>
        <div className="mt-3 space-y-2">
          {photos.map((p, i) => (
            <div
              key={i}
              className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-2 rounded-lg border p-2 bg-card"
            >
              {(["before", "during", "after"] as const).map((field) => (
                <div key={field} className="space-y-1">
                  <Label className="text-sm text-muted-foreground">
                    {field}
                  </Label>
                  {p[field] ? (
                    <div className="relative">
                      <a href={p[field]} target="_blank" rel="noreferrer">
                        <img
                          src={p[field]}
                          alt={field}
                          className="rounded border h-24 w-full object-cover"
                        />
                      </a>
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        className="absolute right-1 top-1 h-7 w-7"
                        onClick={() => deleteImage(field, i)}
                        aria-label={`Delete ${field} image`}
                        title={`Delete ${field} image`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => pickFile(field, i)}
                      className="w-full h-24 rounded border border-dashed grid place-items-center text-xs text-muted-foreground hover:bg-accent"
                    >
                      <span className="flex items-center gap-1">
                        <UploadCloud className="h-3 w-3" />
                        Upload
                      </span>
                    </button>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="self-center"
                onClick={() => setPhotos((a) => a.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-5">
        <h2 className="font-display text-xl font-bold">Sign-off</h2>
        <div className="mt-3 grid md:grid-cols-3 gap-4">
          <div className="rounded-lg border p-4 bg-card">
            <Label>Client Signature</Label>
            <SignaturePad value={sigClient || null} onChange={(v) => setSigClient(v ?? "")} label="Client signature" />
            <div className="mt-3 text-sm text-muted-foreground">Client signature collected on site.</div>
          </div>
          <div className="rounded-lg border p-4 bg-card">
            <Label>Inspector Signature</Label>
            <SignaturePad value={sigInspector || null} onChange={(v) => setSigInspector(v ?? "")} label="Inspector signature" />
            <div className="mt-3 text-sm text-muted-foreground">Inspector signature collected on site.</div>
          </div>
          <div className="rounded-lg border p-4 bg-card">
            <Label>Technician Signature</Label>
            <SignaturePad value={sigTechnician || null} onChange={(v) => setSigTechnician(v ?? "")} label="Technician signature" />
            <div className="mt-3 text-sm text-muted-foreground">Technician signature collected on site.</div>
          </div>
        </div>
      </section>

      <section className="mt-5">
        <Label>General remarks</Label>
        <Textarea rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      </section>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <IncludeDuringToggle
          checked={includeDuring}
          onCheckedChange={setDuringPref}
          hasPhotos={hasDuringPhotos(photos)}
        />
        <Button variant="outline" onClick={exportPdf}>
          <FileDown className="h-4 w-4 mr-1" />
          Export PDF
        </Button>
        <Button
          onClick={save}
          disabled={saving || loadingSaved || projectOnHold}
          title={projectOnHold ? ON_HOLD_NOTICE : undefined}
        >
          <Save className="h-4 w-4 mr-1" />
          Save inspection
        </Button>
        {/* stays mounted while the confirm step is open, since saving reloads the form */}
        {(canComplete || confirmOpen) && (
          <Dialog open={confirmOpen} onOpenChange={(open) => !saving && setConfirmOpen(open)}>
            <DialogTrigger asChild>
              <Button
                variant="dark"
                disabled={saving || projectOnHold}
                title={projectOnHold ? ON_HOLD_NOTICE : undefined}
              >
                <CheckCircle2 className="h-4 w-4 mr-1" />
                Complete work (final inspection)
              </Button>
            </DialogTrigger>
            {/* Cancel is the way out, so the corner close button is hidden */}
            <DialogContent className="max-w-md [&>button]:hidden">
              <DialogHeader>
                <DialogTitle>Mark this project as completed?</DialogTitle>
                <DialogDescription>
                  This saves the final inspection and moves the project to Completed. This can&apos;t be undone.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2">
                <Button variant="outline" disabled={saving} onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={saving}
                  onClick={async () => {
                    await completeWork();
                    setConfirmOpen(false);
                  }}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Complete project
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </div>
  );
}
