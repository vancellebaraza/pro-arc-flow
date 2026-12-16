import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { applyRelease, usePwa } from "@/lib/pwa";
import { useReleased } from "@/lib/release";

/** "Update available" at the top of a mobile menu, while there is something to update to. */
export function UpdateMenuItem() {
  const { updateReady } = usePwa();
  const released = useReleased();
  if (!updateReady && released) return null;
  return (
    <>
      <DropdownMenuItem onSelect={applyRelease} className="cursor-pointer font-semibold text-brand">
        <span className="h-2 w-2 rounded-full bg-brand" aria-hidden />
        Update available
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}
