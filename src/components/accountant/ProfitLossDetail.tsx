import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { formatDay } from "@/lib/generalLedger";
import { checkAccount, type PlItem } from "@/lib/plDetail";
import type { AccountBalance } from "@/lib/reportSums";

const fmt = (cents: number) => (cents / 100).toFixed(2);

interface ControlsProps {
  showDetails: boolean;
  onShowDetails: (v: boolean) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  loading: boolean;
}

export function PlDetailControls({
  showDetails,
  onShowDetails,
  onExpandAll,
  onCollapseAll,
  loading,
}: ControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <Switch id="pl-show-details" checked={showDetails} onCheckedChange={onShowDetails} />
        <Label htmlFor="pl-show-details" className="text-sm">
          Show details
        </Label>
      </div>
      {showDetails && (
        <>
          <Button variant="outline" size="sm" onClick={onExpandAll}>
            Expand all
          </Button>
          <Button variant="outline" size="sm" onClick={onCollapseAll}>
            Collapse all
          </Button>
        </>
      )}
      {showDetails && loading && (
        <span className="text-sm text-muted-foreground">Loading entries…</span>
      )}
    </div>
  );
}

interface SectionProps {
  title: string;
  totalLabel: string;
  rows: AccountBalance[];
  total: number;
  itemsByAccount: Map<string, PlItem[]>;
  /** false while the entries are still loading or failed to load */
  itemsReady: boolean;
  showDetails: boolean;
  collapsed: Set<string>;
  onToggle: (accountId: string) => void;
}

/** One P&L section (Cost of sales or Expenses): accounts with their listed entries. */
export function PlSection({
  title,
  totalLabel,
  rows,
  total,
  itemsByAccount,
  itemsReady,
  showDetails,
  collapsed,
  onToggle,
}: SectionProps) {
  return (
    <div>
      <h3 className="mb-2 font-medium">{title}</h3>
      {rows.map((r) => {
        const items = itemsByAccount.get(r.id);
        const open = showDetails && !collapsed.has(r.id);
        const check = checkAccount(r.balance, items);
        const canExpand = showDetails && itemsReady;
        return (
          <div key={r.id} className="border-b border-border/40 last:border-b-0">
            <div className="flex items-center justify-between gap-3 py-1 text-sm">
              {canExpand ? (
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-1 text-left hover:underline"
                  aria-expanded={open}
                  onClick={() => onToggle(r.id)}
                >
                  {open ? (
                    <ChevronDown className="h-4 w-4 shrink-0" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    ({items?.length ?? 0} {(items?.length ?? 0) === 1 ? "entry" : "entries"})
                  </span>
                </button>
              ) : (
                <span>{r.name}</span>
              )}
              <span>{r.balance.toFixed(2)}</span>
            </div>
            {open && (
              <div className="mb-2 ml-5 overflow-x-auto">
                {(items?.length ?? 0) === 0 ? (
                  <p className="py-1 text-xs text-muted-foreground">No entries listed.</p>
                ) : (
                  <table className="w-full min-w-[640px] text-xs">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1 pr-2 font-normal">Date</th>
                        <th className="py-1 pr-2 font-normal">Description</th>
                        <th className="py-1 pr-2 font-normal">Reference</th>
                        <th className="py-1 pr-2 font-normal">Vendor</th>
                        <th className="py-1 pr-2 font-normal">Project</th>
                        <th className="py-1 text-right font-normal">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(items ?? []).map((it) => (
                        <tr key={it.lineId} className="border-b border-border/30">
                          <td className="whitespace-nowrap py-1 pr-2">{formatDay(it.date)}</td>
                          <td className="py-1 pr-2">{it.description || "—"}</td>
                          <td className="py-1 pr-2">{it.reference || "—"}</td>
                          <td className="py-1 pr-2">{it.vendor || "—"}</td>
                          <td className="py-1 pr-2">{it.jobNumber || "—"}</td>
                          <td className="py-1 text-right">{fmt(it.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-medium">
                        <td colSpan={5} className="py-1 pr-2">
                          Subtotal
                        </td>
                        <td className="py-1 text-right">{fmt(check.listed)}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            )}
            {showDetails && itemsReady && !check.ok && (
              <p className="mb-1 ml-5 text-xs font-medium text-red-700" role="alert">
                Listed entries add up to {fmt(check.listed)} but the account total is{" "}
                {fmt(check.total)} (out by {fmt(Math.abs(check.diff))}).
              </p>
            )}
          </div>
        );
      })}
      <div className="flex justify-between border-t py-1 text-sm font-medium">
        <span>{totalLabel}</span>
        <span>{total.toFixed(2)}</span>
      </div>
    </div>
  );
}
