import { useLayoutEffect, useState, type RefObject } from "react";

/** The element's width, kept current, so a table can drop columns it can't fit. */
export function useWidth(ref: RefObject<HTMLElement | null>, initial = 1200) {
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resize = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    resize.observe(el);
    return () => resize.disconnect();
  }, [ref]);
  return width;
}
