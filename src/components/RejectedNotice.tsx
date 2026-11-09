import { REJECTED_NOTICE } from "@/lib/projectState";

/** One clear line shown in place of actions on a rejected project. */
export default function RejectedNotice({ className = "" }: { className?: string }) {
  return (
    <div
      role="status"
      className={`rounded-md border px-3 py-2 text-sm font-medium ${className}`}
      style={{
        color: "var(--destructive)",
        borderColor: "var(--destructive)",
      }}
    >
      {REJECTED_NOTICE}
    </div>
  );
}
