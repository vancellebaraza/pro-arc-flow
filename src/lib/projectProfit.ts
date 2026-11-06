// Project profit: revenue (before VAT) minus direct costs (5000-series bills) per project.
// Pure functions, money in integer cents, dates compared as YYYY-MM-DD strings.
import { matchesInvoiceSearch } from "./invoiceSearch";

export type PpSort = "profit" | "margin" | "revenue" | "job";

export const PP_SORTS: { key: PpSort; label: string }[] = [
  { key: "profit", label: "Gross profit, high to low" },
  { key: "margin", label: "Margin, high to low" },
  { key: "revenue", label: "Revenue, high to low" },
  { key: "job", label: "Job number" },
];

export interface PpProject {
  id: string;
  job_number: string | null;
  title: string | null;
  location: string | null;
  client_name: string | null;
}

export interface PpInvoice {
  id: string;
  invoice_number: string;
  issue_date: string;
  /** total minus VAT, cents */
  revenue: number;
  project_id: string | null;
}

export interface PpBill {
  id: string;
  bill_number: string | null;
  description: string;
  bill_date: string;
  /** cents */
  amount: number;
  status: string;
  project_id: string | null;
  account_code: string;
  account_name: string;
}

export interface PpRange {
  from: string;
  to: string;
}

export interface PpCostLine {
  code: string;
  name: string;
  amount: number;
}

export interface PpRow {
  project: PpProject;
  revenue: number;
  costs: number;
  profit: number;
  /** percent with one decimal, null when revenue is 0 */
  margin: number | null;
  costByAccount: PpCostLine[];
  invoices: PpInvoice[];
  bills: PpBill[];
}

export interface PpReport {
  rows: PpRow[];
  totals: { revenue: number; costs: number; profit: number; margin: number | null };
  unassigned: { amount: number; count: number };
  /** Revenue of live invoices that could not be tied to a project. */
  unlinkedRevenue: number;
}

export const COST_STATUSES = ["approved", "partially_paid", "paid"];
export const isCostOfSalesCode = (code: string) => /^5\d{3}$/.test(code);

const within = (d: string, r: PpRange) => (!r.from || d >= r.from) && (!r.to || d <= r.to);

export const marginOf = (profit: number, revenue: number) =>
  revenue === 0 ? null : Math.round((profit / revenue) * 1000) / 10;

export function buildProjectProfit(
  projects: PpProject[],
  invoices: PpInvoice[],
  bills: PpBill[],
  range: PpRange,
  query: string,
  sort: PpSort,
): PpReport {
  const byProject = new Map<string, { invoices: PpInvoice[]; bills: PpBill[] }>();
  const slot = (id: string) => {
    let s = byProject.get(id);
    if (!s) byProject.set(id, (s = { invoices: [], bills: [] }));
    return s;
  };

  let unlinkedRevenue = 0;
  for (const inv of invoices) {
    if (!within(inv.issue_date, range)) continue;
    if (inv.project_id) slot(inv.project_id).invoices.push(inv);
    else unlinkedRevenue += inv.revenue;
  }

  const unassigned = { amount: 0, count: 0 };
  for (const b of bills) {
    if (!COST_STATUSES.includes(b.status)) continue;
    if (!isCostOfSalesCode(b.account_code)) continue;
    if (!within(b.bill_date, range)) continue;
    if (b.project_id) slot(b.project_id).bills.push(b);
    else {
      unassigned.amount += b.amount;
      unassigned.count += 1;
    }
  }

  const projectById = new Map(projects.map((p) => [p.id, p]));
  let rows: PpRow[] = [];
  for (const [id, s] of byProject) {
    const project = projectById.get(id) ?? {
      id,
      job_number: null,
      title: "Unknown project",
      location: null,
      client_name: null,
    };
    const revenue = s.invoices.reduce((t, i) => t + i.revenue, 0);
    const costs = s.bills.reduce((t, b) => t + b.amount, 0);
    const byAcc = new Map<string, PpCostLine>();
    for (const b of s.bills) {
      const cur = byAcc.get(b.account_code);
      if (cur) cur.amount += b.amount;
      else byAcc.set(b.account_code, { code: b.account_code, name: b.account_name, amount: b.amount });
    }
    const profit = revenue - costs;
    rows.push({
      project,
      revenue,
      costs,
      profit,
      margin: marginOf(profit, revenue),
      costByAccount: [...byAcc.values()].sort((a, b) => (a.code < b.code ? -1 : 1)),
      invoices: [...s.invoices].sort((a, b) => (a.issue_date < b.issue_date ? -1 : 1)),
      bills: [...s.bills].sort((a, b) => (a.bill_date < b.bill_date ? -1 : 1)),
    });
  }

  const q = query.trim();
  if (q) {
    rows = rows.filter((r) =>
      // Reuses the invoice search: words must all match; a number also matches the revenue amount.
      matchesInvoiceSearch(
        {
          invoice_number: "",
          total: r.revenue / 100,
          job_number: r.project.job_number,
          project_title: r.project.title,
          site_location: r.project.location,
          client_name: r.project.client_name,
        },
        q,
      ),
    );
  }

  const jobKey = (r: PpRow) => r.project.job_number ?? "";
  rows.sort((a, b) => {
    switch (sort) {
      case "profit":
        return b.profit - a.profit || (jobKey(a) < jobKey(b) ? -1 : 1);
      case "revenue":
        return b.revenue - a.revenue || (jobKey(a) < jobKey(b) ? -1 : 1);
      case "margin": {
        // Rows without a margin (no revenue) go last.
        if (a.margin === null && b.margin === null) return jobKey(a) < jobKey(b) ? -1 : 1;
        if (a.margin === null) return 1;
        if (b.margin === null) return -1;
        return b.margin - a.margin || (jobKey(a) < jobKey(b) ? -1 : 1);
      }
      default:
        return jobKey(a) < jobKey(b) ? -1 : jobKey(a) > jobKey(b) ? 1 : 0;
    }
  });

  const revenue = rows.reduce((t, r) => t + r.revenue, 0);
  const costs = rows.reduce((t, r) => t + r.costs, 0);
  return {
    rows,
    totals: { revenue, costs, profit: revenue - costs, margin: marginOf(revenue - costs, revenue) },
    unassigned,
    unlinkedRevenue,
  };
}

/** Plain number for CSV, 2 decimals, no thousands separators. */
export const cents2 = (c: number) => (c / 100).toFixed(2);
