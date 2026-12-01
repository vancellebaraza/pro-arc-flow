import { useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { projectLabel, type LinkOptions } from "@/lib/journalLinks";
import { matchesProjectSearch } from "@/lib/projectSearch";

interface Option {
  id: string;
  label: string;
  hint?: string | null;
}

const MAX_SHOWN = 100;

function SearchPicker({
  id,
  name,
  searchPlaceholder,
  selectedId,
  selectedLabel,
  options,
  onChange,
}: {
  id: string;
  name: string;
  searchPlaceholder: string;
  selectedId: string;
  selectedLabel: string;
  /** The options matching the typed text. */
  options: (text: string) => Option[];
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const matches = open ? options(text) : [];

  return (
    <div className="flex gap-1">
      {/* modal: lets the list scroll while it sits above the entry dialog */}
      <Popover
        modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setText("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="min-w-0 flex-1 justify-between font-normal"
          >
            <span className={`truncate ${selectedId ? "" : "text-muted-foreground"}`}>
              {selectedId ? selectedLabel : `No ${name}`}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(24rem,90vw)] p-0">
          <Command shouldFilter={false}>
            <CommandInput value={text} onValueChange={setText} placeholder={searchPlaceholder} />
            <CommandList>
              <CommandEmpty>No matches.</CommandEmpty>
              {matches.slice(0, MAX_SHOWN).map((o) => (
                <CommandItem
                  key={o.id}
                  value={o.id}
                  onSelect={() => {
                    onChange(o.id);
                    setOpen(false);
                    setText("");
                  }}
                >
                  <Check className={`mr-2 h-4 w-4 shrink-0 ${o.id === selectedId ? "" : "opacity-0"}`} />
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && <span className="block truncate text-xs opacity-70">{o.hint}</span>}
                  </span>
                </CommandItem>
              ))}
              {matches.length > MAX_SHOWN && (
                <p className="px-3 py-2 text-xs text-muted-foreground">Type to narrow the list.</p>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selectedId && (
        <Button type="button" variant="ghost" size="icon" aria-label={`Clear ${name}`} onClick={() => onChange("")}>
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/** Optional Project and Invoice of a journal entry. Empty string means none. */
export function JournalLinkFields({
  options,
  projectId,
  invoiceId,
  onChange,
}: {
  options: LinkOptions;
  projectId: string;
  invoiceId: string;
  onChange: (projectId: string, invoiceId: string) => void;
}) {
  const project = options.projects.find((p) => p.id === projectId);
  const invoice = options.invoices.find((i) => i.id === invoiceId);
  const customer = invoice?.customer ?? project?.client ?? null;
  const projectById = new Map(options.projects.map((p) => [p.id, p]));

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="journal-project">Project (optional)</Label>
          <SearchPicker
            id="journal-project"
            name="project"
            searchPlaceholder="Search job no., title, location…"
            selectedId={projectId}
            selectedLabel={project ? projectLabel(project) : "Selected project"}
            options={(text) =>
              options.projects
                .filter((p) =>
                  matchesProjectSearch({ job_number: p.job_number, title: p.title, location: p.location }, text),
                )
                .map((p) => ({ id: p.id, label: projectLabel(p), hint: p.location }))
            }
            // An invoice only stays while it belongs to the chosen project.
            onChange={(next) => onChange(next, next && invoice?.project_id === next ? invoiceId : "")}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="journal-invoice">Invoice (optional)</Label>
          <SearchPicker
            id="journal-invoice"
            name="invoice"
            searchPlaceholder="Search invoice no., customer…"
            selectedId={invoiceId}
            selectedLabel={invoice?.invoice_number ?? "Selected invoice"}
            options={(text) => {
              const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
              return options.invoices
                .filter((i) => i.status !== "void" && (!projectId || i.project_id === projectId))
                .map((i) => {
                  const p = i.project_id ? projectById.get(i.project_id) : undefined;
                  return {
                    id: i.id,
                    label: i.invoice_number,
                    hint: [i.customer, p?.job_number, i.status.replace(/_/g, " ")].filter(Boolean).join(" · "),
                  };
                })
                .filter((o) => words.every((w) => `${o.label} ${o.hint}`.toLowerCase().includes(w)));
            }}
            // Picking an invoice sets its project; clearing the invoice leaves the project.
            onChange={(next) => {
              const picked = options.invoices.find((i) => i.id === next);
              onChange(picked ? (picked.project_id ?? "") : projectId, next);
            }}
          />
        </div>
      </div>
      {customer && (
        <p className="break-words text-sm">
          <span className="text-muted-foreground">Customer: </span>
          {customer}
        </p>
      )}
    </div>
  );
}
