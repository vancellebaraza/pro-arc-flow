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
}

export const NOTIF_COLUMNS = "id,user_id,project_id,title,body,link,read_at,created_at,kind";
export const NOTIF_LIMIT = 30;

const FINANCE_BILLS = new Set(["bill_awaiting_approval", "bill_approved"]);

/**
 * The page to open for this notification, for this role. null means there is no good target:
 * the notification is just marked read.
 */
export function notificationTarget(role: AppRole, n: Pick<Notif, "kind" | "project_id">): string | null {
  const { kind, project_id: pid } = n;
  const money = (): string | null => {
    if (kind && FINANCE_BILLS.has(kind)) return "/accountant/bills";
    if (kind === "payment_received") return "/accountant/payments";
    if (kind === "ready_to_invoice") return "/accountant/invoices";
    return null;
  };

  switch (role) {
    case "accountant": {
      // The accountant area has no project page: project_completed and approved quotes lead to invoicing.
      const m = money();
      if (m) return m;
      if (kind === "project_completed" || kind === "quotation_approved") return "/accountant/invoices";
      return null;
    }
    case "admin":
      // Admins open projects through the engineer area (which admins may enter).
      return money() ?? (pid ? `/engineer/${pid}` : null);
    case "mini_admin":
      // Mini admins have no access to finance, so bill and payment notices only get marked read.
      if (kind && (FINANCE_BILLS.has(kind) || kind === "payment_received" || kind === "ready_to_invoice")) return null;
      return pid ? `/mini-admin/Engineer/${pid}` : null;
    case "engineer":
      return pid && !isFinance(kind) ? `/engineer/${pid}` : null;
    case "project_view_admin":
      return pid && !isFinance(kind) ? `/project-viewer/${pid}` : null;
    default:
      return pid && !isFinance(kind) ? `/client/${pid}` : null;
  }
}

function isFinance(kind: string | null): boolean {
  return !!kind && (FINANCE_BILLS.has(kind) || kind === "payment_received" || kind === "ready_to_invoice");
}
