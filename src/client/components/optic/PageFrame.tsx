import { useEffect, useRef, type ReactNode } from "react";
import { CaretRightIcon } from "@phosphor-icons/react";

/**
 * The frame every Optic page sits in. The page owns its scroll, so:
 * - `head` (title, tabs, actions) and `band` (a search or filter bar) scroll
 *   with the content,
 * - `dock` sits below the scroll area, so a selection bar never covers a row.
 */
export function PageFrame({
  head,
  band,
  dock,
  children,
}: {
  head?: ReactNode;
  band?: ReactNode;
  dock?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="o-page">
      <div className="o-scroll">
        {head}
        {band ? <div className="o-band">{band}</div> : null}
        <div className="o-content">{children}</div>
      </div>
      {dock}
    </div>
  );
}

/**
 * A page title row. With `tabs`, the title and the open searches share the row,
 * like tabs above an address bar; without, it is a title with an optional
 * description and actions on the right.
 */
/**
 * The page's title row.
 * - A top-level page: `title`, an optional `description` line, `actions`.
 * - With open searches: `title`, then `tabs`, then `actions`, on one row.
 * - A page inside an area (one audit, one business, one report): `parent` is
 *   the way back, a link styled `o-crumb-link` naming the area. It leads the
 *   row, where the area's own title sat on the page before, so going back is
 *   clicking the word you came from. `title` names the object, `meta` adds a
 *   status or date after it, `description` a line below.
 */
export function PageHead({
  title,
  description,
  tabs,
  actions,
  parent,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  tabs?: ReactNode;
  actions?: ReactNode;
  parent?: ReactNode;
  meta?: ReactNode;
}) {
  if (parent) {
    return (
      <header className="o-trail-head">
        <div className="o-trail">
          <nav className="o-crumbs" aria-label="Breadcrumb">
            {parent}
            <CaretRightIcon aria-hidden />
          </nav>
          <h1 title={typeof title === "string" ? title : undefined}>{title}</h1>
          {meta ? <div className="o-trail-meta">{meta}</div> : null}
        </div>
        {actions ? <div className="o-trail-actions">{actions}</div> : null}
        {description ? <p className="o-trail-desc">{description}</p> : null}
      </header>
    );
  }
  if (tabs) {
    return (
      <header className="o-head">
        <h1>{title}</h1>
        <span className="o-vsep" aria-hidden />
        {tabs}
        {actions}
      </header>
    );
  }
  return (
    <header className="o-page-head">
      <div className="o-page-head-text">
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="o-page-head-actions">{actions}</div> : null}
    </header>
  );
}

function isTyping(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  // A focused checkbox or radio takes no text, so shortcuts still work there.
  if (target instanceof HTMLInputElement)
    return target.type !== "checkbox" && target.type !== "radio";
  return target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * Single-key page shortcuts ("/" to search, "f" for filters), ignored while
 * typing or while a dialog or popover is open.
 */
export function usePageShortcuts(keys: Record<string, () => void>) {
  const keysRef = useRef(keys);
  keysRef.current = keys;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      if (
        document.querySelector(
          '[data-slot="dialog-content"], [data-slot="popover-content"]',
        )
      )
        return;
      const run = keysRef.current[event.key.toLowerCase()];
      if (!run) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
