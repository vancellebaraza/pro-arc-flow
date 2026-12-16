import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { applyUpdate, usePwa } from "@/lib/pwa";

/** "Update available" at the top of a mobile menu, only while a new version is waiting. */
export function UpdateMenuItem() {
  const { updateReady } = usePwa();
  if (!updateReady) return null;
  return (
    <>
      <DropdownMenuItem onSelect={applyUpdate} className="cursor-pointer font-semibold text-brand">
        <span className="h-2 w-2 rounded-full bg-brand" aria-hidden />
        Update available
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}
