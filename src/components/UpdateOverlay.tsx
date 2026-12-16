import { usePwa } from "@/lib/pwa";

/** Covers the page while the new version takes over. */
export function UpdateOverlay() {
  const { updating } = usePwa();
  if (!updating) return null;
  return (
    <div
      className="update-overlay fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-white/90 text-neutral-900 backdrop-blur-md"
      role="alert"
      aria-busy="true"
    >
      <img src="/fusion_logo_page1.png" alt="FusionPro" className="update-overlay-logo h-24 w-auto" />
      <div className="h-1 w-48 overflow-hidden rounded-full bg-neutral-200" aria-hidden>
        <div className="update-overlay-bar h-full w-full origin-left bg-brand" />
      </div>
      <p className="text-sm font-medium">Updating FusionPro…</p>
    </div>
  );
}
