import { useCallback, useMemo } from "react";
import { captureClientEvent } from "@/client/lib/posthog";

/** From the active search changing to visible data. Attach to a real
 * result, never a placeholder or a panel taller than the viewport. */
export function useFirstResult(feature: string, searchKey: string) {
  const search = useMemo(
    () => ({ searchKey, startedAt: performance.now(), reported: false }),
    [searchKey],
  );
  return useCallback(
    (node: HTMLElement | null) => {
      if (
        !node ||
        search.reported ||
        typeof IntersectionObserver === "undefined"
      )
        return;
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (
            !entry?.isIntersecting ||
            entry.intersectionRatio < 0.5 ||
            search.reported ||
            !node.isConnected
          )
            return;
          search.reported = true;
          observer.disconnect();
          if (document.visibilityState !== "visible") return;
          captureClientEvent("search:first_result", {
            feature,
            result: node.dataset.result,
            duration_ms: Math.round(performance.now() - search.startedAt),
          });
        },
        { threshold: 0.5 },
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [search, feature],
  );
}
