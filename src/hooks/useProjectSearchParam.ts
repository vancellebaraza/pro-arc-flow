import { useCallback } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";

/** The `?q=` search text of the current route, and a setter that keeps it in the URL. */
export function useProjectSearchParam(): [string, (value: string) => void] {
  const search = useSearch({ strict: false }) as { q?: string };
  const navigate = useNavigate();
  const setQ = useCallback(
    (value: string) => {
      navigate({
        to: ".",
        search: ((prev: Record<string, unknown>) => ({ ...prev, q: value || undefined })) as never,
        replace: true,
      });
    },
    [navigate],
  );
  return [search.q ?? "", setQ];
}
