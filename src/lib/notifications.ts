// Notifications: the row type, where a click should go for each role, and the icon for each kind.
// The database creates the rows (only for the people they concern); the stored `link` column is
// ignored on purpose, because it does not know which area the current user's role can open.
import type { AppRole } from "@/lib/auth";

export interface Notif {
  id: string;
  user_id: string;
  project_id: string | null;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  kind: string | null;
  /** Who the row is for: accountant, admin, mini_admin, engineer, client, or null (older rows). */
  audience: string | null;
}

export const NOTIF_COLUMNS = "id,user_id,project_id,title,body,link,read_at,created_at,kind,audience";
export const NOTIF_LIMIT = 30;

/**
 * Which notifications a screen shows. One person can hold both the admin and accountant roles, so the
 * accountant area shows only audience = 'accountant', and every other area shows rows for the user's
 * role plus the older rows that have no audience.
 */
export type NotifScope = { area: "accountant" } | { area: "other"; role: AppRole };

export function inScope(scope: NotifScope, n: Pick<Notif, "audience">): boolean {
  if (scope.area === "accountant") return n.audience === "accountant";
  return n.audience === null || n.audience === scope.role;
}

export const scopeKey = (scope: NotifScope) => (scope.area === "accountant" ? "accountant" : `other:${scope.role}`);

/** Where a click goes: a path plus optional search params. */
export interface NotifTarget {
  to: string;
  search?: Record<string, string>;
}

const FINANCE_KINDS = new Set(["bill_awaiting_approval", "bill_approved", "payment_received", "ready_to_invoice"]);
const isFinance = (kind: string | null) => !!kind && FINANCE_KINDS.has(kind);

/**
 * The page to open for this notification, for the role the user is acting in. null means there is
 * no good target: the notification is just marked read. The accountant never leaves the accounts area.
 */
export function notificationTarget(role: AppRole, n: Pick<Notif, "kind" | "project_id">): NotifTarget | null {
  const { kind, project_id: pid } = n;
  const withProject = pid ? { project: pid } : undefined;

  const money = (): NotifTarget | null => {
    if (kind === "bill_awaiting_approval" || kind === "bill_approved") return { to: "/accountant/bills", search: withProject };
    if (kind === "payment_received") return { to: "/accountant/payments" };
    if (kind === "ready_to_invoice" || kind === "project_completed") return { to: "/accountant/invoices", search: withProject };
    return null;
  };

  switch (role) {
    case "accountant":
      return money();
    case "admin":
      return (kind !== "project_completed" ? money() : null) ?? (pid ? { to: `/engineer/${pid}` } : null);
    case "mini_admin":
      // Mini admins have no access to finance, so those notices only get marked read.
      return !isFinance(kind) && pid ? { to: `/mini-admin/Engineer/${pid}` } : null;
    case "engineer":
      return !isFinance(kind) && pid ? { to: `/engineer/${pid}` } : null;
    case "project_view_admin":
      return !isFinance(kind) && pid ? { to: `/project-viewer/${pid}` } : null;
    default:
      return !isFinance(kind) && pid ? { to: `/client/${pid}` } : null;
  }
}
