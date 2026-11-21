import { createFileRoute } from "@tanstack/react-router";
import { ProjectAccountsPage } from "@/components/accountant/ProjectAccountsPage";

// Under the mini-admin layout, so the mini_admin and admin role guard applies.
export const Route = createFileRoute("/_authenticated/mini-admin/Admin/project-accounts")({
  component: ProjectAccountsPage,
});
