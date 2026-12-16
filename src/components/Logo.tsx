import { SantaHat } from "@/components/SantaHat";
import { isChristmasSeason } from "@/lib/season";
import { useReleased } from "@/lib/release";
import { cn } from "@/lib/utils";

export function Logo({
  className = "h-8 w-auto",
  wrapperClassName,
  dashboard,
}: {
  className?: string;
  wrapperClassName?: string;
  /** Dashboards wear the hat whether or not the public release has been switched on. */
  dashboard?: boolean;
}) {
  const released = useReleased();
  const assetUrl = "/fusion_logo_page1.png";
  const logo = <img src={assetUrl} alt="FusionPro" className={className} />;
  if (!isChristmasSeason() || !(dashboard || released)) return logo;
  return (
    // shrink-wraps the image, so the hat can be placed by percentages and nothing moves
    <span className={cn("relative flex w-fit shrink-0", wrapperClassName)}>
      {logo}
      {/* over the top-left of the mark, which sits inside the PNG's transparent margin */}
      <SantaHat className="left-[8%] top-[11%] w-[22%]" />
    </span>
  );
}
