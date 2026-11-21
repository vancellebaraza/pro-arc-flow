import {
  createFileRoute,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useMyRoles, signOutClean } from "@/lib/auth";
import { getRolesCached, getUserCached } from "@/lib/auth-cache";
import { AppShell } from "@/components/AppShell";
import {
  LayoutDashboard,
  ClipboardPlus,
  Wrench,
  ShieldCheck,
  Briefcase,
  Calendar,
  BarChart3,
  Eye,
  FolderKanban,
} from "lucide-react";
import { lazy, Suspense } from "react";
const SHELL_TITLE: Record<string, string> = {
  admin: "Admin",
  accountant: "Accountant",
  mini_admin: "Mini Admin",
  engineer: "Engineer",
  client: "Client",
  project_view_admin: "Project Viewer",
};

const AIAssistant = lazy(() =>
  import("@/components/AIAssistant").then((m) => ({ default: m.AIAssistant })),
);

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await getUserCached();
    if (error || !data.user) throw redirect({ to: "/auth" });
    // Load roles once here so requireRole and the layout reuse them.
    await getRolesCached(data.user.id);
    return { user: data.user };
  },
  component: AuthedLayout,
});

function AuthedLayout() {
  const { primaryRole, loading } = useMyRoles();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isMiniAdminPage = pathname.startsWith("/mini-admin");
  const isAccountantPage = pathname.startsWith("/accountant");
  const isStandaloneSectionPage = isMiniAdminPage || isAccountantPage;
  const links =
    primaryRole === "admin"
      ? [
          { to: "/admin", label: "Admin", icon: ShieldCheck },
          { to: "/accountant", label: "Accountant", icon: ShieldCheck },
          { to: "/accountant/project-accounts", label: "Project Accounts", icon: FolderKanban },
          { to: "/admin/analysis", label: "Analysis", icon: BarChart3 },
          { to: "/admin/vendors", label: "Vendor Management", icon: Briefcase },
          { to: "/admin/todos", label: "Staff To Do", icon: Calendar },
          { to: "/engineer", label: "Engineer view", icon: Wrench },
          { to: "/client", label: "Client view", icon: ClipboardPlus },
        ]
      : primaryRole === "accountant"
        ? [{ to: "/accountant", label: "Accountant", icon: ShieldCheck }]
        : primaryRole === "mini_admin"
          ? [{ to: "/mini-admin", label: "Mini Admin", icon: ShieldCheck }]
          : primaryRole === "engineer"
            ? [
                { to: "/engineer", label: "Engineer", icon: Wrench },
                { to: "/engineer/todos", label: "To Do List", icon: Calendar },
              ]
            : primaryRole === "project_view_admin"
              ? [{ to: "/project-viewer", label: "Project Viewer", icon: Eye }]
              : [
                  { to: "/client", label: "My projects", icon: LayoutDashboard },
                  { to: "/client/new", label: "New request", icon: ClipboardPlus },
                ];

  const content = loading ? (
    <div className="p-4 text-sm text-muted-foreground">Loading…</div>
  ) : (
    <Outlet />
  );

  // Mini-admin and accountant pages bring their own layout, so they are not wrapped again.
  if (isStandaloneSectionPage) {
    return (
      <div className="min-h-screen w-full bg-background">
        <main className="min-w-0">{content}</main>
        <Suspense fallback={null}>
          <AIAssistant />
        </Suspense>
      </div>
    );
  }

  return (
    <>
      <AppShell
        title={SHELL_TITLE[primaryRole] ?? "FusionPro"}
        links={links}
        onSignOut={() => signOutClean(navigate)}
      >
        {content}
      </AppShell>
      <Suspense fallback={null}>
        <AIAssistant />
      </Suspense>
    </>
  );
}
