
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { addDays, addWeeks, format, startOfWeek, subWeeks } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { SERVICES, STATUS_LABEL, statusColorClasses } from "@/lib/services";
import { ArrowLeft, ArrowRight, Check, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ProjectSearchBar, NoProjectsMatch } from "@/components/ProjectSearchBar";
import { useProjectSearchParam } from "@/hooks/useProjectSearchParam";
import { matchesProjectSearch, validateProjectSearch } from "@/lib/projectSearch";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import ProgressButton from "@/components/ProgressButton";
import type { ProgressCategory } from "@/lib/progress";
import { getUserCached } from "@/lib/auth-cache";

export const Route = createFileRoute("/_authenticated/mini-admin/Engineer/")({
  validateSearch: validateProjectSearch,
  component: EngineerHome,
});

interface Project {
  id: string;
  job_number: string | null;
  client_id: string;
  client_name?: string | null;
  title: string;
  service: string;
  status: string;
  location: string | null;
  engineer_id: string | null;
  created_at: string;
  scheduled_date: string | null;
}

interface StaffTodo {
  id: string;
  staff_user_id: string;
  todo_date: string;
  activity: string;
  location: string | null;
  is_done: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface TodoEditState {
  date: Date;
  todo?: StaffTodo;
}

const emptyTodoForm = {
  activity: "",
  location: "",
  is_done: false,
};

function EngineerHome() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [todos, setTodos] = useState<StaffTodo[]>([]);
  const [engineerName, setEngineerName] = useState<string>("Engineer");
  const [engineerId, setEngineerId] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState<Date>(() =>
    startOfWeek(new Date(), { weekStartsOn: 1 }),
  );
  const [staffRowAdded, setStaffRowAdded] = useState(false);
  const [editState, setEditState] = useState<TodoEditState | null>(null);
  const [form, setForm] = useState(() => ({ ...emptyTodoForm }));
  const [loading, setLoading] = useState(true);
  const [savingTodo, setSavingTodo] = useState(false);
  const [q, setQ] = useProjectSearchParam();
  const [progressMap, setProgressMap] = useState<Record<string, ProgressCategory>>({});

  const visibleDates = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: userData, error: userError } = await getUserCached();
      if (userError || !userData.user) {
        toast.error("Unable to verify current engineer.");
        return;
      }

      setEngineerId(userData.user.id);

      const [
        { data: projectRows },
        { data: profileRows },
        { data: todoRows, error: todoError },
        { data: progressRows, error: progressError },
      ] = await Promise.all([
          supabase
            .from("projects")
            .select("id,job_number,client_id,title,service,status,location,engineer_id,created_at,scheduled_date")
            .eq("archived", false)
            .order("created_at", { ascending: false }),
          supabase.from("profiles").select("full_name").eq("id", userData.user.id).maybeSingle(),
          (supabase as any)
            .from("staff_todos")
            .select("*")
            .eq("staff_user_id", userData.user.id)
            .gte("todo_date", format(weekStart, "yyyy-MM-dd"))
            .lte("todo_date", format(addDays(weekStart, 6), "yyyy-MM-dd"))
            .order("todo_date", { ascending: true }),
          (supabase as any).from("project_progress").select("project_id,progress"),
        ]);

      if (todoError) {
        toast.error(todoError.message);
      }
      if (progressError) {
        console.error("Could not load project progress", progressError);
      }

      setProgressMap(
        ((progressRows ?? []) as { project_id: string; progress: ProgressCategory }[]).reduce<
          Record<string, ProgressCategory>
        >((map, row) => {
          map[row.project_id] = row.progress;
          return map;
        }, {}),
      );

      const rows = (projectRows ?? []) as Project[];
      const clientIds = [...new Set(rows.map((p) => p.client_id).filter(Boolean))];
      const { data: clients } = clientIds.length
        ? await supabase.from("profiles").select("id,full_name").in("id", clientIds)
        : { data: [] as { id: string; full_name: string | null }[] };
      const clientNames = new Map((clients ?? []).map((c) => [c.id, c.full_name]));
      setProjects(rows.map((p) => ({ ...p, client_name: clientNames.get(p.client_id) ?? null })));
      setEngineerName(profileRows?.full_name || userData.user.user_metadata?.full_name || userData.user.email?.split("@")[0] || "Engineer");
      setTodos((todoRows ?? []) as StaffTodo[]);
      setStaffRowAdded((todoRows ?? []).length > 0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to load engineer dashboard");
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = projects.filter((p) => matchesProjectSearch(p, q));

  const todoMap = new Map(todos.map((todo) => [`${todo.staff_user_id}|${todo.todo_date}`, todo]));
  const doneCount = todos.filter((todo) => todo.is_done).length;
  const notDoneCount = todos.filter((todo) => !todo.is_done).length;

  async function changeProgress(projectId: string, next: ProgressCategory | null) {
    const previous = progressMap[projectId] ?? null;

    // Update the screen straight away, then undo it if saving fails.
    setProgressMap((current) => {
      const copy = { ...current };
      if (next) copy[projectId] = next;
      else delete copy[projectId];
      return copy;
    });

    const { data: userData } = await getUserCached();
    const query = next
      ? (supabase as any).from("project_progress").upsert(
          {
            project_id: projectId,
            progress: next,
            updated_by: userData.user?.id ?? null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "project_id" },
        )
      : (supabase as any).from("project_progress").delete().eq("project_id", projectId);

    const { error } = await query;
    if (error) {
      setProgressMap((current) => {
        const copy = { ...current };
        if (previous) copy[projectId] = previous;
        else delete copy[projectId];
        return copy;
      });
      toast.error(error.message);
      return;
    }
    toast.success(next ? `Progress set to "${next}"` : "Progress cleared");
  }

  function openTodoEditor(date: Date, todo?: StaffTodo) {
    setEditState({ date, todo });
    setForm({
      activity: todo?.activity ?? "",
      location: todo?.location ?? "",
      is_done: todo?.is_done ?? false,
    });
  }

  function resetTodoEditor() {
    setEditState(null);
    setForm({ ...emptyTodoForm });
  }

  async function saveTodo() {
    if (!editState || !engineerId) return;
    if (!form.activity.trim()) {
      toast.error("Please enter an activity before saving.");
      return;
    }

    setSavingTodo(true);
    try {
      if (editState.todo) {
        const { error } = await (supabase as any)
          .from("staff_todos")
          .update({
            activity: form.activity,
            location: form.location || null,
            is_done: form.is_done,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editState.todo.id)
          .eq("staff_user_id", engineerId);

        if (error) throw error;
        toast.success("Task updated.");
      } else {
        const { error } = await (supabase as any).from("staff_todos").insert([
          {
            staff_user_id: engineerId,
            todo_date: format(editState.date, "yyyy-MM-dd"),
            activity: form.activity,
            location: form.location || null,
            is_done: form.is_done,
            created_by: engineerId,
          },
        ]);

        if (error) throw error;
        toast.success("Task created.");
      }

      setStaffRowAdded(true);
      resetTodoEditor();
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save task");
    } finally {
      setSavingTodo(false);
    }
  }

  return (
    <div className="fade-in">
      <div className="flex items-end justify-between flex-wrap gap-4 mb-4">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">Engineer dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Pick a project to open inspection, quotation, worksheet and more.
          </p>
        </div>
      </div>

        <ProjectSearchBar
          className="mb-4"
          value={q}
          onChange={setQ}
          shown={filtered.length}
          total={projects.length}
        />

      {loading ? (
        <p className="text-sm text-muted-foreground mb-4">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="mb-4">
          {projects.length === 0 ? (
            <div className="rounded-xl border bg-card p-6 text-center text-muted-foreground">
              No projects found.
            </div>
          ) : (
            <NoProjectsMatch onClear={() => setQ("")} />
          )}
        </div>
      ) : (
        <ul className="mb-5 grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(380px,100%),1fr))]">
          {filtered.map((p) => {
            const svc = SERVICES.find((s) => s.key === p.service);
            const colors = statusColorClasses(p.status);
            return (
              <li
                key={p.id}
                className="relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card p-5 pl-6 shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-[var(--shadow-raised-hover)] active:scale-[0.98] motion-reduce:transform-none md:p-6 md:pl-7"
              >
                {/* The whole card opens the project; the progress button sits above it. */}
                <Link
                  to="/mini-admin/Engineer/$projectId"
                  params={{ projectId: p.id }}
                  aria-label={`Open ${p.title}`}
                  className="absolute inset-0 z-0"
                />
                <div className={`absolute inset-y-0 left-0 w-[3px] ${colors.dot}`} />
                <div className="pointer-events-none relative z-10 flex flex-1 flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span className="min-w-0 break-words text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
                      {p.job_number ? `${p.job_number} · ` : ""}{svc?.label ?? p.service}
                    </span>
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <ProgressButton
                        value={progressMap[p.id] ?? null}
                        onChange={(value) => changeProgress(p.id, value)}
                      />
                      <span className={`inline-flex items-center gap-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${colors.badge}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${colors.dot}`} />
                        {STATUS_LABEL[p.status] ?? p.status}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-3 line-clamp-2 text-lg font-semibold leading-snug">{p.title}</h3>
                  <p className="mt-1 truncate text-sm text-muted-foreground">{p.location ?? "—"}</p>
                  <div className="mt-auto pt-4">
                    <div className="flex items-center justify-between border-t pt-3 text-sm text-muted-foreground">
                      <span>
                        {p.scheduled_date ? `Scheduled ${p.scheduled_date}` : "Unscheduled"}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mb-4 rounded-xl border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold">My Staff To Do Row</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Add your weekly activity row here. Admin will see these entries in Staff To Do.
            </p>
            <div className="mt-3 flex flex-wrap gap-3 text-sm text-muted-foreground">
              <span>Week starting: {format(weekStart, "MMM d, yyyy")}</span>
<div className="flex gap-2">
  <span className="bg-green-500 text-white px-3 py-1 rounded-md">
    Done: {doneCount}
  </span>

  <span className="bg-red-500 text-white px-3 py-1 rounded-md">
    Not done: {notDoneCount}
  </span>
</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setWeekStart((current) => subWeeks(current, 1))}
            >
              <ArrowLeft className="h-4 w-4 mr-1" /> Previous week
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setWeekStart((current) => addWeeks(current, 1))}
            >
              Next week <ArrowRight className="h-4 w-4 ml-1" />
            </Button>

          </div>
        </div>

    
          <div className="mt-5 overflow-x-auto rounded-xl border">
            <table className="min-w-full border-separate border-spacing-0">
              <thead>
                <tr className="bg-background">
                  <th className="sticky left-0 z-10 border-b border-border bg-background px-4 py-3 text-left text-sm font-semibold">
                    Staff
                  </th>
                  {visibleDates.map((date) => (
                    <th
                      key={format(date, "yyyy-MM-dd")}
                      className="border-b border-border px-4 py-3 text-left text-sm font-semibold"
                    >
                      {format(date, "EEE d MMM")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="odd:bg-surface even:bg-card">
                  <td className="sticky left-0 z-10 border-r border-border bg-background px-4 py-3 font-medium">
                    {engineerName}
                  </td>
                  {visibleDates.map((date) => {
                    const todo = engineerId
                      ? todoMap.get(`${engineerId}|${format(date, "yyyy-MM-dd")}`)
                      : undefined;
                    const statusClasses = todo
                      ? todo.is_done
                        ? "border-emerald-200 bg-emerald-500/10 text-emerald-900"
                        : "border-rose-200 bg-rose-500/10 text-rose-900"
                      : "border-border bg-muted/40 text-muted-foreground";

                    return (
                      <td
                        key={format(date, "yyyy-MM-dd")}
                        className="border-b border-border px-3 py-3 align-top"
                      >
                        <button
                          type="button"
                          onClick={() => openTodoEditor(date, todo)}
                          className={`w-full rounded-xl border p-3 text-left transition hover:shadow-sm ${statusClasses}`}
                        >
                          {todo ? (
                            <>
                              <div className="text-sm font-semibold">{todo.activity}</div>
                              <div className="mt-1 text-sm text-muted-foreground">
                                {todo.location ?? "No location"}
                              </div>
                              <div className="mt-2 inline-flex items-center gap-2 rounded-full bg-white/80 px-2 py-1 text-xs font-semibold text-slate-700">
                                <span
                                  className={todo.is_done ? "text-emerald-700" : "text-rose-700"}
                                >
                                  {todo.is_done ? "Done" : "Not done"}
                                </span>
                              </div>
                            </>
                          ) : (
                            <div className="text-sm text-muted-foreground">No entry</div>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
      
          
        
      </section>

      <Dialog
        open={Boolean(editState)}
        onOpenChange={(open) => {
          if (!open) resetTodoEditor();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editState?.todo ? "Edit task" : "Add task"}</DialogTitle>
            <DialogDescription>
              {editState
                ? `Date: ${format(editState.date, "EEEE, MMM d")}`
                : "Choose the activity and location for this task."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div>
              <Label>Activity</Label>
              <Textarea
                value={form.activity}
                onChange={(event) => setForm({ ...form, activity: event.target.value })}
                rows={4}
                placeholder="Describe the activity"
              />
            </div>
            <div>
              <Label>Location</Label>
              <Input
                value={form.location}
                onChange={(event) => setForm({ ...form, location: event.target.value })}
                placeholder="Location or site"
              />
            </div>
            <div className="flex items-center gap-3">
              <Label className="mb-0">Status</Label>
              <Button
                variant={form.is_done ? "secondary" : "outline"}
                size="sm"
                onClick={() => setForm((current) => ({ ...current, is_done: !current.is_done }))}
              >
                {form.is_done ? (
                  <Check className="mr-2 h-4 w-4" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                {form.is_done ? "Done" : "Not done"}
              </Button>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => resetTodoEditor()}>
              Cancel
            </Button>
            <Button type="button" onClick={saveTodo} disabled={savingTodo}>
              Save task
            </Button>
          </DialogFooter>
          <DialogClose className="absolute right-4 top-4 text-muted-foreground hover:text-foreground">
            Close
          </DialogClose>
        </DialogContent>
      </Dialog>
    </div>
  );
}
