import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

// PageFrame scrolls the whole page, including any cards above the grid.
// Keep full-page selection and keyboard indices even when most rows are absent.
const OVERSCAN = 6;
const INITIAL_ROWS = 32;

export function useGridRows<T>(rows: T[], virtualize: boolean) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const [range, setRange] = useState({ start: 0, end: INITIAL_ROWS });
  const windowed = virtualize && rows.length > INITIAL_ROWS;
  const pendingFocus = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!bodyRef.current?.contains(document.activeElement)) setFocusIndex(0);
  }, [rows]);

  useLayoutEffect(() => {
    if (!windowed) return;
    const body = bodyRef.current;
    if (!body) return;
    const scroller = body.closest(".o-scroll");
    const rowHeight = body.querySelector<HTMLElement>(".o-row")?.offsetHeight;
    if (!scroller || !rowHeight) {
      setRange({ start: 0, end: rows.length });
      return;
    }
    const measure = () => {
      const offset =
        scroller.getBoundingClientRect().top - body.getBoundingClientRect().top;
      const start = Math.max(
        0,
        Math.min(rows.length - 1, Math.floor(offset / rowHeight) - OVERSCAN),
      );
      const end = Math.min(
        rows.length,
        Math.max(
          start + 1,
          Math.ceil((offset + scroller.clientHeight) / rowHeight) + OVERSCAN,
        ),
      );
      setRange((previous) =>
        previous.start === start && previous.end === end
          ? previous
          : { start, end },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    const content = body.closest(".o-content");
    if (content) observer.observe(content);
    scroller.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", measure);
    };
  }, [windowed, rows.length]);

  useLayoutEffect(() => {
    const index = pendingFocus.current;
    if (index === null) return;
    pendingFocus.current = null;
    bodyRef.current
      ?.querySelector<HTMLElement>(`[data-row-index="${index}"]`)
      ?.focus();
  });

  function onFocus(event: FocusEvent<HTMLElement>) {
    const row = event.target.closest<HTMLElement>("[data-row-index]");
    if (row) setFocusIndex(Number(row.dataset.rowIndex));
  }

  function navigateRows(event: KeyboardEvent<HTMLElement>) {
    let index;
    switch (event.key) {
      case "ArrowDown":
      case "j":
        index = focusIndex + 1;
        break;
      case "ArrowUp":
      case "k":
        index = focusIndex - 1;
        break;
      case "Home":
        index = 0;
        break;
      case "End":
        index = rows.length - 1;
        break;
      case "PageDown":
      case "PageUp": {
        const body = bodyRef.current;
        const rowHeight =
          body?.querySelector<HTMLElement>(".o-row")?.offsetHeight;
        const height = body?.closest(".o-scroll")?.clientHeight;
        if (!height || !rowHeight) return;
        index =
          focusIndex +
          (event.key === "PageDown" ? 1 : -1) *
            Math.max(1, Math.floor(height / rowHeight) - 1);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
    const next = Math.max(0, Math.min(rows.length - 1, index));
    if (next === focusIndex) return;
    pendingFocus.current = next;
    setFocusIndex(next);
  }

  function renderRows(render: (row: T, index: number) => ReactNode) {
    if (!windowed) return rows.map(render);
    const rendered: ReactNode[] = [];
    let cursor = 0;
    const gap = (to: number) => {
      if (to > cursor)
        rendered.push(
          <div
            key={`gap-${cursor}`}
            aria-hidden
            style={{ height: `calc(var(--o-row) * ${to - cursor})` }}
          />,
        );
      cursor = to;
    };
    const add = (index: number) => {
      gap(index);
      rendered.push(render(rows[index], index));
      cursor = index + 1;
    };
    // Keep a tab stop mounted when scrolling away from the focused row.
    const pinned = Math.min(focusIndex, rows.length - 1);
    if (pinned < range.start) add(pinned);
    for (let i = range.start; i < Math.min(rows.length, range.end); i++) add(i);
    if (pinned >= range.end) add(pinned);
    gap(rows.length);
    return rendered;
  }
  return {
    bodyRef,
    focusIndex,
    setFocusIndex,
    onFocus,
    navigateRows,
    renderRows,
  };
}
