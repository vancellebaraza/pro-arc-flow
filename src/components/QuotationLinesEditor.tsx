import { memo, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  GripVertical,
  Heading,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { QuotationLineDraft } from "@/lib/quotationItems";

export type QuotationLine = QuotationLineDraft & { actual_cost?: number | null };
type LineType = QuotationLine["type"];

/** A blank line with its own id, so rows keep their identity while they move. */
export function newQuotationLine(type: LineType, description = ""): QuotationLine {
  return {
    id: crypto.randomUUID(),
    type,
    description,
    unit: type === "item" ? "pcs" : "",
    qty: type === "item" ? 1 : 0,
    unit_cost: 0,
    amount: 0,
  };
}

interface RowActions {
  update: (id: string, patch: Partial<QuotationLine>) => void;
  insert: (id: string, type: LineType, where: "above" | "below") => void;
  duplicate: (id: string) => void;
  move: (id: string, step: -1 | 1) => void;
  remove: (id: string) => void;
  dragStart: (id: string) => void;
  drop: (targetId: string) => void;
  /** Focuses the row that was just inserted once the menu has closed. */
  menuClosed: (event: Event) => void;
}

function createActions(
  setItems: Dispatch<SetStateAction<QuotationLine[]>>,
  pendingFocus: { current: string | null },
  dragged: { current: string | null },
  inputs: Map<string, HTMLInputElement>,
): RowActions {
  const insertAt = (id: string, offset: 0 | 1, make: (row: QuotationLine) => QuotationLine) => {
    const newId = crypto.randomUUID();
    pendingFocus.current = newId;
    setItems((rows) => {
      const i = rows.findIndex((row) => row.id === id);
      if (i === -1) return rows;
      const next = rows.slice();
      next.splice(i + offset, 0, { ...make(rows[i]), id: newId });
      return next;
    });
  };
  const moveTo = (rows: QuotationLine[], from: number, to: number) => {
    const next = rows.slice();
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    return next;
  };

  return {
    update: (id, patch) =>
      setItems((rows) =>
        rows.map((row) => {
          if (row.id !== id) return row;
          const next = { ...row, ...patch };
          if (next.type === "subtitle") {
            return { ...next, unit: "", qty: 0, unit_cost: 0, amount: 0 };
          }
          next.amount = Number(next.qty) * Number(next.unit_cost) || 0;
          return next;
        }),
      ),
    insert: (id, type, where) =>
      insertAt(id, where === "above" ? 0 : 1, () => newQuotationLine(type)),
    // A copy is a new line: it has no bills or recorded cost of its own.
    duplicate: (id) => insertAt(id, 1, (row) => ({ ...row, actual_cost: null })),
    move: (id, step) =>
      setItems((rows) => {
        const i = rows.findIndex((row) => row.id === id);
        const to = i + step;
        if (i === -1 || to < 0 || to >= rows.length) return rows;
        return moveTo(rows, i, to);
      }),
    remove: (id) => setItems((rows) => rows.filter((row) => row.id !== id)),
    dragStart: (id) => {
      dragged.current = id;
    },
    drop: (targetId) => {
      const id = dragged.current;
      dragged.current = null;
      if (!id || id === targetId) return;
      setItems((rows) => {
        const from = rows.findIndex((row) => row.id === id);
        const to = rows.findIndex((row) => row.id === targetId);
        return from === -1 || to === -1 ? rows : moveTo(rows, from, to);
      });
    },
    menuClosed: (event) => {
      const id = pendingFocus.current;
      pendingFocus.current = null;
      const input = id ? inputs.get(id) : undefined;
      if (!input) return;
      event.preventDefault();
      input.focus();
    },
  };
}

const LineRow = memo(function LineRow({
  row,
  number,
  isFirst,
  isLast,
  actions,
  inputs,
}: {
  row: QuotationLine;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  actions: RowActions;
  inputs: Map<string, HTMLInputElement>;
}) {
  const id = row.id!;
  const subtitle = row.type === "subtitle";
  const label = `Row ${number}`;
  const descriptionRef = (node: HTMLInputElement | null) => {
    if (node) inputs.set(id, node);
    else inputs.delete(id);
  };

  const handle = (
    <span
      draggable
      aria-hidden="true"
      title="Drag to reorder"
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(number));
        const tr = event.currentTarget.closest("tr");
        if (tr) event.dataTransfer.setDragImage(tr, 16, 16);
        actions.dragStart(id);
      }}
      className="flex h-9 w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
    >
      <GripVertical className="h-4 w-4" />
    </span>
  );

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`${label} menu`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="row-menu" onCloseAutoFocus={actions.menuClosed}>
        <DropdownMenuItem onSelect={() => actions.insert(id, "item", "above")}>
          <ArrowUpToLine /> Insert item above
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.insert(id, "item", "below")}>
          <ArrowDownToLine /> Insert item below
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.insert(id, "subtitle", "above")}>
          <Heading /> Insert sub-heading above
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.insert(id, "subtitle", "below")}>
          <Heading /> Insert sub-heading below
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => actions.duplicate(id)}>
          <Copy /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isFirst} onSelect={() => actions.move(id, -1)}>
          <ArrowUp /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isLast} onSelect={() => actions.move(id, 1)}>
          <ArrowDown /> Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onSelect={() => actions.remove(id)}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const dropTarget = {
    onDragOver: (event: React.DragEvent) => event.preventDefault(),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      actions.drop(id);
    },
  };

  if (subtitle) {
    return (
      <tr className="border-t bg-muted" {...dropTarget}>
        <td colSpan={5} className="p-1">
          <div className="flex items-center gap-1">
            {handle}
            <Input
              ref={descriptionRef}
              value={row.description}
              placeholder="Subtitle"
              aria-label={`${label} sub-heading`}
              onChange={(e) => actions.update(id, { description: e.target.value })}
              className="flex-1 font-bold"
            />
          </div>
        </td>
        <td className="p-1">{menu}</td>
      </tr>
    );
  }

  return (
    <tr className="border-t" {...dropTarget}>
      <td className="p-1">
        <div className="flex items-center gap-1">
          {handle}
          <Input
            ref={descriptionRef}
            value={row.description}
            placeholder="Item"
            aria-label={`${label} description`}
            onChange={(e) => actions.update(id, { description: e.target.value })}
          />
        </div>
      </td>
      <td className="p-1">
        <Input
          value={row.unit}
          placeholder="pcs / m / hr"
          aria-label={`${label} unit`}
          onChange={(e) => actions.update(id, { unit: e.target.value })}
        />
      </td>
      <td className="p-1">
        <Input
          type="number"
          value={row.qty}
          aria-label={`${label} quantity`}
          onChange={(e) => actions.update(id, { qty: Number(e.target.value) })}
          className="text-right"
        />
      </td>
      <td className="p-1">
        <Input
          type="number"
          step="0.01"
          value={row.unit_cost}
          aria-label={`${label} unit cost`}
          onChange={(e) => actions.update(id, { unit_cost: Number(e.target.value) })}
          className="text-right"
        />
      </td>
      <td className="p-2 text-right tabular-nums">{row.amount.toFixed(2)}</td>
      <td className="p-1">{menu}</td>
    </tr>
  );
});

const HEAD = "sticky top-0 z-10 bg-surface p-2 shadow-[0_1px_0_var(--border)]";

/** The line items table of a quotation: edit in place, insert anywhere, reorder. */
export function QuotationLinesEditor({
  items,
  setItems,
}: {
  items: QuotationLine[];
  setItems: Dispatch<SetStateAction<QuotationLine[]>>;
}) {
  const pendingFocus = useRef<string | null>(null);
  const dragged = useRef<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>()).current;
  // Stable, so editing one row does not re-render the others.
  const actions = useMemo(
    () => createActions(setItems, pendingFocus, dragged, inputs),
    [setItems, inputs],
  );

  const append = (type: LineType) => setItems((rows) => [...rows, newQuotationLine(type)]);

  return (
    <section className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">Line Items</h2>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => append("item")}>
            <Plus className="h-4 w-4 mr-1" />
            Add row
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => append("subtitle")}>
            <Plus className="h-4 w-4 mr-1" />
            Add Subtitle
          </Button>
        </div>
      </div>
      <div className="mt-3 max-h-[70vh] overflow-auto rounded-2xl border">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="text-left">
            <tr>
              <th className={HEAD}>Description / Detail</th>
              <th className={`${HEAD} w-24`}>Unit</th>
              <th className={`${HEAD} w-24 text-right`}>Quantity</th>
              <th className={`${HEAD} w-32 text-right`}>Unit Cost</th>
              <th className={`${HEAD} w-32 text-right`}>Amount (KES)</th>
              <th className={`${HEAD} w-12`}>
                <span className="sr-only">Row actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((row, i) => (
              <LineRow
                key={row.id}
                row={row}
                number={i + 1}
                isFirst={i === 0}
                isLast={i === items.length - 1}
                actions={actions}
                inputs={inputs}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Totals that stay on screen while a long quotation is edited. */
export function QuotationTotalsBar({
  subtotal,
  labour,
  vatRate,
  vatAmount,
  grandTotal,
}: {
  subtotal: number;
  labour: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
}) {
  const money = (value: number) =>
    value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const parts: Array<[string, number]> = [
    ["Sub-total", subtotal],
    ["Labour", labour],
    [`VAT (${vatRate}%)`, vatAmount],
  ];

  return (
    <div className="sticky bottom-0 z-20 mt-5 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 rounded-2xl border bg-card py-3 pl-4 pr-20 text-sm shadow-[var(--shadow-pop)]">
      {parts.map(([name, value]) => (
        <span key={name} className="text-muted-foreground">
          {name} <strong className="tabular-nums text-foreground">{money(value)}</strong>
        </span>
      ))}
      <span className="text-base font-semibold">
        Grand Total (KES) <strong className="tabular-nums">{money(grandTotal)}</strong>
      </span>
    </div>
  );
}
