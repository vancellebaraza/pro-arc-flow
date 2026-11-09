/**
 * The readable message of anything that was thrown or returned as an error. Database errors from
 * the Supabase client are plain objects with a `message`, not `Error` instances, so an
 * `instanceof Error` check alone would hide the real text. Falls back when there is no message.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  return fallback;
}
