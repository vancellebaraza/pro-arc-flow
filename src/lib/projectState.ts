/** A rejected project is closed: it cannot be approved, scheduled, inspected, quoted, invoiced or completed. */
export const REJECTED_NOTICE = "This project was rejected and is closed.";

export function isRejectedProject(status: string | null | undefined): boolean {
  return status === "rejected";
}
