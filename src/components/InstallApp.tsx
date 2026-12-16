import { Download, Share } from "lucide-react";
import { cn } from "@/lib/utils";
import { promptInstall, usePwa } from "@/lib/pwa";

/** "Install app" for the sidebar footer; a Share tip on iPhone; nothing once installed. */
export function InstallApp({ rowAlign, showLabel }: { rowAlign: string; showLabel: string }) {
  const { canInstall, iosTip } = usePwa();
  if (!canInstall && !iosTip) return null;
  const Icon = canInstall ? Download : Share;
  const text = canInstall ? "Install app" : "Share → Add to Home Screen";
  const Row = canInstall ? "button" : "div";
  return (
    <Row
      {...(canInstall ? { type: "button" as const, onClick: () => void promptInstall() } : {})}
      title={text}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl p-1.5 text-left text-sm text-white/75",
        canInstall && "press outline-none hover:bg-white/6 hover:text-white focus-visible:ring-2 focus-visible:ring-ring",
        rowAlign,
      )}
    >
      <span className="tile-ink grid h-11 w-11 shrink-0 place-items-center rounded-xl">
        <Icon className="h-5 w-5" />
      </span>
      <span className={showLabel}>{text}</span>
    </Row>
  );
}
