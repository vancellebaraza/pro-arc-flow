import * as SwitchPrimitives from "@radix-ui/react-switch";

/**
 * "Include 'During' section" option for the inspection PDF export.
 *
 * Motion follows emilkowalski/skills -> emil-design-eng: exact properties only (never
 * `transition: all`), a strong ease-out curve, ~150ms, a 0.97 press scale for instant
 * feedback, and no motion at all for people who prefer reduced motion.
 */
const EASE = "ease-[cubic-bezier(0.23,1,0.32,1)]";

export default function IncludeDuringToggle({
  checked,
  onCheckedChange,
  hasPhotos,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  hasPhotos: boolean;
}) {
  return (
    <label
      className={`flex select-none items-center gap-2 rounded-md px-1 py-1 text-sm transition-transform duration-150 ${EASE} active:scale-[0.97] motion-reduce:transition-none`}
      title={hasPhotos ? undefined : "No During photos yet"}
    >
      <SwitchPrimitives.Root
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label="Include 'During' section in the PDF"
        className={`peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-[background-color] duration-150 ${EASE} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-[state=checked]:bg-primary data-[state=unchecked]:bg-input motion-reduce:transition-none`}
      >
        <SwitchPrimitives.Thumb
          className={`pointer-events-none block h-4 w-4 rounded-full bg-background shadow transition-transform duration-150 ${EASE} data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0 motion-reduce:transition-none`}
        />
      </SwitchPrimitives.Root>
      <span className="cursor-pointer">Include &lsquo;During&rsquo; section</span>
    </label>
  );
}
