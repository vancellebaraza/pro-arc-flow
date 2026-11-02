import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { StatusChip } from "@/components/ui/status-chip";
import { SERVICES, statusColorClasses } from "@/lib/services";
import { ArrowRight } from "lucide-react";
import { ProjectSearchBar, NoProjectsMatch } from "@/components/ProjectSearchBar";
import { useProjectSearchParam } from "@/hooks/useProjectSearchParam";
import { matchesProjectSearch, validateProjectSearch } from "@/lib/projectSearch";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/engineer/")({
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

const NO_PROJECTS: Project[] = [];

function EngineerHome() {
  const [q, setQ] = useProjectSearchParam();

  // Cached list is shown straight away on return visits and always refreshed on mount.
  const { data: cachedProjects, isPending: loading } = useQuery<Project[]>({
    queryKey: ["engineer-projects"],
    staleTime: 30_000,
    refetchOnMount: "always",
    queryFn: async () => {
      try {
        const { data: projectRows } = await supabase
          .from("projects")
          .select("id,job_number,client_id,title,service,status,location,engineer_id,created_at,scheduled_date")
          .eq("archived", false)
          .order("created_at", { ascending: false });

        const rows = (projectRows ?? []) as Project[];
        const clientIds = [...new Set(rows.map((p) => p.client_id).filter(Boolean))];
        const { data: clients } = clientIds.length
          ? await supabase.from("profiles").select("id,full_name").in("id", clientIds)
          : { data: [] as { id: string; full_name: string | null }[] };
        const names = new Map((clients ?? []).map((c) => [c.id, c.full_name]));
        return rows.map((p) => ({ ...p, client_name: names.get(p.client_id) ?? null }));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Unable to load engineer dashboard");
        return [];
      }
    },
  });
  const projects = cachedProjects ?? NO_PROJECTS;

  const filtered = projects.filter((p) => matchesProjectSearch(p, q));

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
          className="mb-5"
          value={q}
          onChange={setQ}
          shown={filtered.length}
          total={projects.length}
        />

      {loading ? (
        <p className="text-sm text-muted-foreground mb-5">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="mb-5">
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
              <li key={p.id}>
                <Link
                  to="/engineer/$projectId"
                  params={{ projectId: p.id }}
                  className="relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card p-5 pl-6 shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-[var(--shadow-raised-hover)] active:scale-[0.98] motion-reduce:transform-none md:p-6 md:pl-7"
                >
                  <div className={`absolute inset-y-0 left-0 w-[3px] ${colors.dot}`} />
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span className="min-w-0 break-words text-[13px] font-medium uppercase tracking-wide text-muted-foreground">
                      {p.job_number ? `${p.job_number} · ` : ""}{svc?.label ?? p.service}
                    </span>
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      <StatusChip status={p.status} />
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
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
