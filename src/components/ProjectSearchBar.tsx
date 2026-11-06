import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface Props {
  /** Search text currently applied (from the URL). */
  value: string;
  onChange: (value: string) => void;
  shown: number;
  total: number;
  className?: string;
  /** What is being counted, singular. Defaults to "project". */
  noun?: string;
  placeholder?: string;
}

/** Search box with a short debounce, a clear button and an "x of y projects" count. */
export function ProjectSearchBar({
  value,
  onChange,
  shown,
  total,
  className,
  noun = "project",
  placeholder = "Search job no., title, client, location…",
}: Props) {
  const [text, setText] = useState(value);
  const committed = useRef(value);

  // Follow the URL when it changes from outside (back/forward), but not our own updates.
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => {
    if (text === committed.current) return;
    const t = setTimeout(() => {
      committed.current = text;
      onChange(text);
    }, 200);
    return () => clearTimeout(t);
  }, [text, onChange]);

  function clear() {
    committed.current = "";
    setText("");
    onChange("");
  }

  const searching = value.trim() !== "";

  return (
    <div className={cn("w-full min-w-0", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={`Search ${noun}s`}
          autoComplete="off"
          className="h-11 pl-9 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
        />
        {text && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:bg-accent hover:text-foreground active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <p className="mt-1.5 text-sm text-muted-foreground" aria-live="polite">
        {searching ? `${shown} of ${total} ${noun}s` : `${total} ${total === 1 ? noun : `${noun}s`}`}
      </p>
    </div>
  );
}

export function NoProjectsMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="rounded-xl border bg-card p-6 text-center">
      <p className="text-muted-foreground">No projects match your search.</p>
      <button type="button" onClick={onClear} className="mt-2 text-sm font-medium underline underline-offset-4">
        Clear search
      </button>
    </div>
  );
}
