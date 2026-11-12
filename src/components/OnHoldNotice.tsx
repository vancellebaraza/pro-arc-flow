import { PauseCircle } from "lucide-react";

interface Props {
  reason?: string | null;
  className?: string;
}

/** One clear line shown on a project that is on hold. The project keeps its real stage. */
export default function OnHoldNotice({ reason, className = "" }: Props) {
  return (
    <div
      role="status"
      className={`flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 ${className}`}
    >
      <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>
        <span className="font-medium">On hold — resume to continue.</span>
        {reason ? <span className="block text-amber-800">Reason: {reason}</span> : null}
      </div>
    </div>
  );
}
