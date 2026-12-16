import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { applyUpdate, usePwa } from "@/lib/pwa";

/** Shown only while a new version is waiting. Glass like the bell's button. */
export function UpdatePill({ className }: { className?: string }) {
  const { updateReady, updating } = usePwa();
  if (!updateReady) return null;
  return (
    // the appear animation sits on a wrapper so it does not override the press transform
    <span className={cn("update-pill-in inline-flex shrink-0", className)} role="status">
      <button
        type="button"
        onClick={applyUpdate}
        disabled={updating}
        className="bell-glass press inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold text-brand outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {updating ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <span className="relative grid h-2 w-2 place-items-center" aria-hidden>
            <span className="update-pill-pulse absolute inset-0 rounded-full bg-brand" />
            <span className="relative h-2 w-2 rounded-full bg-brand" />
          </span>
        )}
        {updating ? "Updating…" : "Update available"}
      </button>
    </span>
  );
}
