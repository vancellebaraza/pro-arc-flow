/** A rejected project is closed: it cannot be approved, scheduled, inspected, quoted, invoiced or completed. */
export const REJECTED_NOTICE = "This project was rejected and is closed.";

export function isRejectedProject(status: string | null | undefined): boolean {
  return status === "rejected";
}

/** Shown wherever a stage-changing action is disabled because the project is on hold. */
export const ON_HOLD_NOTICE = "On hold — resume to continue";

/** Only admin and mini_admin may put a project on hold or resume it. */
export function canManageHold(roles: readonly string[]): boolean {
  return roles.includes("admin") || roles.includes("mini_admin");
}

/** On hold does not change status. Rejected and completed projects cannot be put on hold. */
export function canPutOnHold(status: string | null | undefined): boolean {
  return status !== "rejected" && status !== "completed";
}
