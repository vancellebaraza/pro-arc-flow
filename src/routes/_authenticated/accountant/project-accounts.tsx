import { createFileRoute } from "@tanstack/react-router";
import { ProjectAccountsPage } from "@/components/accountant/ProjectAccountsPage";

// Under the accountant layout, so the accountant and admin role guard applies.
export const Route = createFileRoute("/_authenticated/accountant/project-accounts")({
  component: ProjectAccountsPage,
});
