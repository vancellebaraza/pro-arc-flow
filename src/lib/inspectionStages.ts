// Mirrors the database rule in enforce_inspection_stage_order: which inspection
// stages can be saved for a project in a given status.
export const INSPECTION_STAGES = [
  { value: "initial", label: "Initial" },
  { value: "during", label: "During work" },
  { value: "final", label: "Final" },
] as const;

/** Returns a plain-language reason the stage can't be used yet, or null if it can. */
export function inspectionStageBlockedReason(stage: string, projectStatus: string | null): string | null {
  if (!projectStatus) return null; // status unknown: let the database decide
  if (stage === "during" && projectStatus !== "scheduled" && projectStatus !== "in_progress") {
    return "Schedule this project first. A During work report can only be saved once the project is scheduled.";
  }
  if (stage === "final" && projectStatus !== "scheduled" && projectStatus !== "in_progress") {
    return "Schedule this project first. A Final report can only be saved once the project is scheduled.";
  }
  return null;
}
