import { SERVICES } from "@/lib/services";

export interface SearchableProject {
  job_number?: string | null;
  title?: string | null;
  client_name?: string | null;
  location?: string | null;
  service?: string | null;
}

/** Route search-param validator: keeps `?q=` through refresh and back/forward. */
export function validateProjectSearch(search: Record<string, unknown>): { q?: string } {
  return typeof search.q === "string" && search.q ? { q: search.q } : {};
}

/**
 * Case-insensitive match on job number, title, client name, location and service.
 * Every word typed must match something, so "john lagos" narrows the list.
 * A number on its own ("56" or "0056") matches job FP-2026-0056 by its sequence number.
 */
export function matchesProjectSearch(project: SearchableProject, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const job = (project.job_number ?? "").toLowerCase();
  const jobParts = job.match(/^[a-z]+-(\d+)-(\d+)$/);
  const serviceLabel = SERVICES.find((s) => s.key === project.service)?.label ?? "";
  const text = [project.title, project.client_name, project.location, project.service, serviceLabel]
    .map((v) => (v ?? "").toLowerCase())
    .join("\n");

  return words.every((word) => {
    if (/^\d+$/.test(word) && jobParts) {
      if (Number(word) === Number(jobParts[2]) || word === jobParts[1]) return true;
    } else if (job.includes(word)) {
      return true;
    }
    return text.includes(word);
  });
}
