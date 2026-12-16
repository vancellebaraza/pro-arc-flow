import { SantaHat } from "@/components/SantaHat";
import { isChristmasSeason } from "@/lib/season";
import { cn } from "@/lib/utils";

export function Logo({
  className = "h-8 w-auto",
  wrapperClassName,
}: {
  className?: string;
  wrapperClassName?: string;
}) {
  const assetUrl = "/fusion_logo_page1.png";
  const logo = <img src={assetUrl} alt="FusionPro" className={className} />;
  if (!isChristmasSeason()) return logo;
  return (
    // shrink-wraps the image, so the hat can be placed by percentages and nothing moves
    <span className={cn("relative flex w-fit shrink-0", wrapperClassName)}>
      {logo}
      {/* over the top-left of the mark, which sits inside the PNG's transparent margin */}
      <SantaHat className="left-[8%] top-[11%] w-[22%]" />
    </span>
  );
}
