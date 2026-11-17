import { useEffect, useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, PauseCircle, PlayCircle, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errorMessage";
import { canPutOnHold } from "@/lib/projectState";
import { cn } from "@/lib/utils";

/** The part of a Work Data Sheet row the panel needs. */
export interface HoldPanelRow {
  id: string;
  jobNo: string;
  title: string;
  clientName: string | null;
  billTo: string | null;
  location: string;
  status: string;
  progress: string;
  onHold: boolean;
  onHoldReason: string | null;
  onHoldAt: string | null;
  onHoldBy: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: HoldPanelRow[];
  /** Reload the sheet after a hold or resume so the panel and the sheet stay in step. */
  onChanged: () => Promise<void> | void;
}

type Tab = "hold" | "held";
type Pending = { mode: "hold" | "resume"; row: HoldPanelRow } | null;

const clientOf = (r: HoldPanelRow) => r.billTo || r.clientName || "—";

export default function HeldProjectsPanel({ open, onOpenChange, rows, onChanged }: Props) {
  const [tab, setTab] = useState<Tab>("hold");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});

  // Fresh state every time the panel opens; descriptions are read once per open.
  useEffect(() => {
    if (!open) return;
    setTab("hold");
    setQuery("");
    setPending(null);
    setReason("");
    let cancelled = false;
    (supabase.from("projects") as any)
      .select("id,description")
      .eq("archived", false)
      .then(({ data }: { data: { id: string; description: string | null }[] | null }) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const p of data ?? []) if (p.description) map[p.id] = p.description;
        setDescriptions(map);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const holdable = useMemo(
    () => rows.filter((r) => !r.onHold && canPutOnHold(r.status)),
    [rows],
  );
  const held = useMemo(() => rows.filter((r) => r.onHold), [rows]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const list = tab === "hold" ? holdable : held;
    if (!q) return list;
    return list.filter((r) =>
      [r.jobNo, r.title, r.clientName, r.billTo, r.location].some((v) =>
        (v ?? "").toLowerCase().includes(q),
      ),
    );
  }, [tab, holdable, held, q]);

  async function confirm() {
    if (!pending) return;
    const trimmed = reason.trim();
    if (pending.mode === "hold" && !trimmed) return;
    setBusy(true);
    const patch = pending.mode === "hold" ? { on_hold: true, on_hold_reason: trimmed } : { on_hold: false };
    const { error } = await (supabase.from("projects") as any).update(patch).eq("id", pending.row.id);
    setBusy(false);
    if (error) {
      toast.error(
        errorMessage(
          error,
          pending.mode === "hold" ? "Could not put the project on hold" : "Could not resume the project",
        ),
      );
      return;
    }
    toast.success(pending.mode === "hold" ? "Project put on hold" : "Project resumed");
    setPending(null);
    setReason("");
    await onChanged();
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => (busy ? undefined : onOpenChange(o))}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="hold-overlay fixed inset-0 z-50 bg-black/30 backdrop-blur-[3px]" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="hold-panel glass-panel fixed inset-x-4 top-4 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden rounded-[22px] text-foreground sm:top-[8vh] sm:max-h-[calc(100vh-120px)]"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-black/10 px-4 py-3 dark:border-white/10">
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                className="-ml-1 gap-1.5 transition-transform duration-150 active:scale-[0.97]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back
              </Button>
            </DialogPrimitive.Close>
            <DialogPrimitive.Title className="font-display text-lg font-bold">
              Held projects
            </DialogPrimitive.Title>
          </header>

          {pending ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <h3 className="font-semibold">
                {pending.mode === "hold" ? "Put on hold" : "Resume project"}
              </h3>
              <div className="glass-field mt-3 rounded-2xl p-3 text-sm">
                <div className="font-semibold">
                  {pending.row.jobNo} · {pending.row.title}
                </div>
                <div className="text-muted-foreground">
                  {clientOf(pending.row)} · {pending.row.location}
                </div>
              </div>
              {pending.mode === "hold" ? (
                <div className="mt-4 space-y-2">
                  <label htmlFor="hold-panel-reason" className="text-sm font-medium">
                    Reason <span className="text-destructive">*</span>
                  </label>
                  <Textarea
                    id="hold-panel-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why is this project on hold?"
                    rows={4}
                    autoFocus
                    className="glass-field"
                  />
                  <p className="text-xs text-muted-foreground">
                    The project keeps its stage. Stage changes are blocked until it is resumed.
                  </p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted-foreground">
                  The project continues from its current stage. Hold reason:{" "}
                  <span className="text-foreground">{pending.row.onHoldReason || "—"}</span>
                </p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  onClick={confirm}
                  disabled={busy || (pending.mode === "hold" && !reason.trim())}
                  className="transition-transform duration-150 active:scale-[0.97]"
                >
                  {busy ? "Saving..." : pending.mode === "hold" ? "Confirm" : "Resume project"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="shrink-0 space-y-3 px-4 pt-3">
                <div role="tablist" aria-label="Hold lists" className="glass-field flex gap-1 rounded-xl p-1">
                  {(
                    [
                      ["hold", "Put on hold", holdable.length],
                      ["held", "On hold", held.length],
                    ] as const
                  ).map(([key, label, count]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={tab === key}
                      onClick={() => setTab(key)}
                      className={cn(
                        "flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
                        tab === key
                          ? "bg-background/80 text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label} <span className="tabular-nums opacity-70">({count})</span>
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search job number, title, client or location"
                    aria-label="Search projects"
                    className="glass-field pl-9"
                  />
                </div>
              </div>

              <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-4">
                {shown.length === 0 && (
                  <li className="py-10 text-center text-sm text-muted-foreground">
                    {q
                      ? "No projects match your search."
                      : tab === "hold"
                        ? "No projects can be put on hold."
                        : "No projects are on hold."}
                  </li>
                )}
                {shown.map((r) => (
                  <li key={r.id} className="glass-field rounded-2xl p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {r.jobNo} · <span className="font-medium">{r.title}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {clientOf(r)} · {r.location}
                        </div>
                        <div className="mt-1 inline-flex rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {r.progress}
                        </div>
                        {tab === "hold" ? (
                          descriptions[r.id] && (
                            <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                              {descriptions[r.id]}
                            </p>
                          )
                        ) : (
                          <p className="mt-1.5 text-xs">
                            <span className="font-medium">Reason:</span> {r.onHoldReason || "—"}
                            <span className="block text-muted-foreground">
                              {r.onHoldAt ? new Date(r.onHoldAt).toLocaleDateString() : "—"}
                              {r.onHoldBy ? ` · by ${r.onHoldBy}` : ""}
                            </span>
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0 gap-1 transition-transform duration-150 active:scale-[0.97]"
                        onClick={() => {
                          setReason("");
                          setPending({ mode: tab === "hold" ? "hold" : "resume", row: r });
                        }}
                      >
                        {tab === "hold" ? (
                          <PauseCircle className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <PlayCircle className="h-4 w-4" aria-hidden="true" />
                        )}
                        {tab === "hold" ? "Hold" : "Resume"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
