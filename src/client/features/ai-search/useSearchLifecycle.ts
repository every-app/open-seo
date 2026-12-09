import { useEffect, useRef } from "react";

/**
 * The URL holds a research page's active search; the page holds the form.
 * Resets the form when the URL changes (back, forward, a recent-search link),
 * and records each successful search in recent searches once. Failed searches
 * stay out of history.
 */
export function useSearchLifecycle({
  urlKey,
  onUrlChange,
  historyKey,
  succeeded,
  onSuccess,
}: {
  /** Changes with the URL search. */
  urlKey: string;
  onUrlChange: () => void;
  /** Identifies the active search. `onSuccess` runs once per key. */
  historyKey: string;
  succeeded: boolean;
  onSuccess: () => void;
}) {
  // Keep the latest callbacks in refs so only a URL change resets the form.
  const onUrlChangeRef = useRef(onUrlChange);
  onUrlChangeRef.current = onUrlChange;
  useEffect(() => {
    onUrlChangeRef.current();
  }, [urlKey]);

  const lastAddedKeyRef = useRef<string | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  useEffect(() => {
    if (!succeeded) return;
    if (lastAddedKeyRef.current === historyKey) return;
    lastAddedKeyRef.current = historyKey;
    onSuccessRef.current();
  }, [succeeded, historyKey]);
}
