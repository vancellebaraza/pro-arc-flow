import { cn } from "@/lib/utils";

/** Decoration only: position and size it with `className` inside a `relative` parent. */
export function SantaHat({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 28"
      className={cn("pointer-events-none absolute -rotate-[18deg] overflow-visible", className)}
      aria-hidden
    >
      <path d="M5 22C7 12 13 4 20 4c5 0 8 4 8 10l-4-2c0 3 0 7 1 10Z" fill="#d42325" />
      <rect x="2" y="20" width="26" height="6" rx="3" fill="#fff" stroke="#d9d9d9" />
      <circle className="santa-pom" cx="27" cy="15" r="3.8" fill="#fff" stroke="#d9d9d9" />
    </svg>
  );
}
