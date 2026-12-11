import { useLayoutEffect, useRef, useState } from "react";

/**
 * For a scroll box: whether more content sits below the fold, so the box can
 * fade its last line only when there is something to scroll to.
 */
export function useMoreBelow<T extends HTMLElement>(contentKey: unknown) {
  const ref = useRef<T>(null);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () =>
      setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    sync();
    el.addEventListener("scroll", sync);
    const resize = new ResizeObserver(sync);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", sync);
      resize.disconnect();
    };
  }, [contentKey]);
  return { ref, more };
}
