import { useEffect, useState } from "react";

type Props = {
  status: string;
  /**
   * Last stage the project reached before it was rejected (see inferReachedStatus).
   * Only used when status is "rejected".
   */
  reachedStatus?: string | null;
  /** Not a stage: the project keeps its real stage and is shown as paused. Rejected wins over it. */
  onHold?: boolean;
  className?: string;
};

const STAGES = [
  { key: "requested", label: "Requested" },
  { key: "inspected", label: "Scope of Work" },
  { key: "quoted", label: "Quoted" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "in_progress", label: "In Progress" },
  { key: "completed", label: "Completed" },
];

/**
 * The project row keeps no history, so work out how far a project got from what exists:
 * inspections, the quotation, client approval and the scheduled date. Null-safe.
 */
export function inferReachedStatus(input: {
  project?: { status?: string | null; scheduled_date?: string | null } | null;
  // client_approved lives on the quotation, not on the project row.
  quotation?: { status?: string | null; client_approved?: boolean | null } | null;
  inspections?: Array<{ stage?: string | null }> | null;
}): string {
  const { project, quotation } = input;
  const inspections = input.inspections ?? [];
  const stages = inspections.map((i) => i.stage);
  const status = project?.status ?? null;
  // A non-rejected status is itself the answer.
  if (status && status !== "rejected" && STAGES.some((s) => s.key === status)) return status;

  if (stages.includes("final")) return "in_progress";
  if (stages.includes("during")) return "in_progress";
  if (project?.scheduled_date) return "scheduled";
  if (quotation?.client_approved || quotation?.status === "approved") return "approved";
  if (quotation) return "quoted";
  if (inspections.length > 0) return "inspected";
  return "requested";
}

export default function ProjectProgress({ status, reachedStatus, onHold = false, className = "" }: Props) {
  const [mounted, setMounted] = useState(false);

  const activeIndex = Math.max(0, STAGES.findIndex((s) => s.key === status));
  const pct = STAGES.length > 1 ? (activeIndex / (STAGES.length - 1)) * 100 : 0;
  const fillColor = "#16a34a";

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 40);
    return () => clearTimeout(t);
  }, []);

  if (status === "rejected") {
    // Steps reached so far in the normal style, then a red "Rejected" end state.
    const reachedIdx = Math.max(
      0,
      STAGES.findIndex((s) => s.key === reachedStatus),
    );
    const steps = STAGES.slice(0, reachedIdx + 1);
    const total = steps.length + 1;
    const greenPct = (reachedIdx / (total - 1)) * 100;
    const red = "var(--destructive)";
    return (
      <div className={`mt-6 ${className}`} role="status" aria-label="Project rejected">
        <div className="text-sm text-muted-foreground mb-3">Project progress</div>
        <div className="relative w-full">
          <div
            className="absolute left-4 right-4 top-1/2 h-1 -translate-y-1/2 rounded-full"
            style={{ background: red }}
          />
          <div
            className="absolute left-4 top-1/2 h-1 -translate-y-1/2 rounded-full"
            style={{ background: fillColor, width: `${greenPct}%` }}
          />
          <div className="relative z-10 flex justify-between items-center px-4">
            {steps.map((s) => (
              <div key={s.key} className="flex-1 flex flex-col items-center text-center min-w-0">
                <div
                  className="w-6 h-6 rounded-full flex items-center justify-center border"
                  style={{ background: fillColor, color: "white", borderColor: fillColor }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <path d="M20 6L9 17l-5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div className="mt-2 text-sm leading-tight text-muted-foreground max-w-[80px]">
                  {s.label}
                </div>
              </div>
            ))}
            <div className="flex-1 flex flex-col items-center text-center min-w-0">
              <div
                className="w-6 h-6 rounded-full flex items-center justify-center border"
                style={{ background: red, borderColor: red }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path d="M18 6L6 18M6 6l12 12" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="mt-2 text-sm leading-tight font-semibold max-w-[80px]" style={{ color: red }}>
                Rejected
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`mt-6 ${className}`}>
      <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
        Project progress
        {onHold && (
          <span className="inline-flex h-6 items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 text-xs font-semibold text-amber-900">
            On hold
          </span>
        )}
      </div>
      <div className="relative w-full">
        <div
          className="absolute left-4 right-4 top-1/2 h-1 -translate-y-1/2 rounded-full"
          style={{ background: "var(--color-border)" }}
        />
        <div
          className="absolute left-4 top-1/2 h-1 -translate-y-1/2 rounded-full transition-all"
          style={{
            background: onHold ? "#d97706" : fillColor,
            width: mounted ? `${pct}%` : "0%",
            transitionDuration: "560ms",
          }}
        />
        <div className="relative z-10 flex justify-between items-center px-4">
          {STAGES.map((s, i) => {
            const done = i <= activeIndex;
            return (
              <div key={s.key} className="flex-1 flex flex-col items-center text-center min-w-0">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center border transition-colors`}
                  style={
                    done
                      ? {
                          background: fillColor,
                          color: "white",
                          borderColor: fillColor,
                        }
                      : {
                          background: "var(--color-surface)",
                          color: "var(--muted-foreground)",
                          borderColor: "var(--color-border)",
                        }
                  }
                >
                  {done ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <path d="M20 6L9 17l-5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  ) : (
                    <div className="w-2 h-2 rounded-full" />
                  )}
                </div>
                <div className="mt-2 text-sm leading-tight text-muted-foreground max-w-[80px]">
                  {s.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
