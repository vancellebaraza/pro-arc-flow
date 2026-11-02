
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { STATUS_LABEL, SERVICES } from "@/lib/services";
import { ArrowRight, Plus } from "lucide-react";
import { ProjectSearchBar, NoProjectsMatch } from "@/components/ProjectSearchBar";
import { useProjectSearchParam } from "@/hooks/useProjectSearchParam";
import { matchesProjectSearch, validateProjectSearch } from "@/lib/projectSearch";

export const Route = createFileRoute(
  "/_authenticated/mini-admin/Admin/Clients/"
)({
  validateSearch: validateProjectSearch,
  component: ClientHome,
});

interface Project {
  id: string;
  job_number: string | null;
  client_id: string;
  title: string;
 service: string;
  status: string;
  location: string | null;
  created_at: string;

  profiles?: {
    full_name: string | null;
    phone: string | null;
    company: string | null;
  };
}

function ClientHome() {
  const [allProjects, setProjects] = useState<Project[]>([]);
  const [q, setQ] = useProjectSearchParam();
  const projects = allProjects.filter((p) =>
    matchesProjectSearch({ ...p, client_name: p.profiles?.full_name }, q),
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);

      // Fetch projects
      const { data: projectsData, error: projectsError } = await supabase
        .from("projects")
        .select(
          "id,job_number,client_id,title,service,status,location,created_at"
        )
        .eq("archived", false)
        .order("created_at", { ascending: false });

      if (projectsError) {
        console.error(projectsError);
        setLoading(false);
        return;
      }

      if (!projectsData) {
        setProjects([]);
        setLoading(false);
        return;
      }

      // Get unique client ids
      const clientIds = [
        ...new Set(projectsData.map((p) => p.client_id)),
      ];

      // Fetch matching profiles
      const { data: profilesData, error: profilesError } = await supabase
        .from("profiles")
        .select("id, full_name, phone, company")
        .in("id", clientIds);

      if (profilesError) {
        console.error(profilesError);
      }

      // Create lookup object
      const profileMap = new Map(
        (profilesData ?? []).map((profile) => [profile.id, profile])
      );

      // Merge profiles into projects
      const mergedProjects = projectsData.map((project) => ({
        ...project,
        profiles: profileMap.get(project.client_id),
      }));

      setProjects(mergedProjects as Project[]);
      setLoading(false);
    })();
  }, []);

  return (
    <div className="fade-in">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">
            Client Projects
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track requests, view inspections and approve quotations.
          </p>
        </div>

        <Button asChild>
          <Link to="/mini-admin/Admin/Clients/new">
            <Plus className="h-4 w-4 mr-1" />
            New request
          </Link>
        </Button>
      </div>

      {allProjects.length > 0 && (
        <ProjectSearchBar
          className="mt-5"
          value={q}
          onChange={setQ}
          shown={projects.length}
          total={allProjects.length}
        />
      )}

      <div className="mt-4">
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading...</p>
        ) : allProjects.length === 0 ? (
          <div className="rounded-xl border bg-card p-6 text-center">
            <p className="text-muted-foreground">No projects yet.</p>

            <Button asChild className="mt-4">
              <Link to="/mini-admin/Admin/Clients/new">
                <Plus className="h-4 w-4 mr-1" />
                Submit your first request
              </Link>
            </Button>
          </div>
        ) : projects.length === 0 ? (
          <NoProjectsMatch onClear={() => setQ("")} />
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {projects.map((p) => {
              const svc = SERVICES.find((s) => s.key === p.service);

              return (
                <li key={p.id}>
                  <Link
                    to="/mini-admin/Admin/Clients/$projectId"
                    params={{ projectId: p.id }}
                    className="flex items-center justify-between gap-4 p-5 hover:bg-accent/50 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">
                          {p.job_number ? `${p.job_number} · ` : ""}{svc?.label ?? p.service}
                        </span>

                        <span className="text-xs rounded-full bg-foreground/5 px-2 py-0.5">
                          {STATUS_LABEL[p.status] ?? p.status}
                        </span>
                      </div>

                      <div className="mt-1 font-medium truncate">
                        {p.title}
                      </div>

                      <div className="text-sm text-muted-foreground">
                        Client: {p.profiles?.full_name ?? "Unknown"}
                      </div>

                      <div className="text-sm text-muted-foreground truncate">
                        {p.location || "—"}
                      </div>
                    </div>

                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}