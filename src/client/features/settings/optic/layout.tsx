import { useId, useRef, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  WarningIcon,
  CheckCircleIcon,
  InfoIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import {
  Btn,
  PageFrame,
  PageHead,
  Panel,
  useLozenge,
} from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

/**
 * A workspace page: the Optic frame, the shared page head (title, one line of
 * description, actions), an optional section nav under it, then the panels.
 * Settings-type pages keep a readable column width.
 */
export function WorkspacePage({
  title,
  parent,
  description,
  actions,
  nav,
  dock,
  wide = false,
  children,
}: {
  title: string;
  /** For a page inside another (a project's settings): the breadcrumb links
   *  before the title, as in PageHead. */
  parent?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** A `NavSeg` of the page's sections. */
  nav?: ReactNode;
  dock?: ReactNode;
  /** Use the full content width (lists), not the settings column. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("o-area-workspace", wide && "o-ws-wide")}>
      <PageFrame
        dock={dock}
        head={
          <div className="o-ws-top">
            <PageHead
              parent={parent}
              title={title}
              description={description}
              actions={actions}
            />
            {nav}
          </div>
        }
      >
        {children}
      </PageFrame>
    </div>
  );
}

/**
 * Section tabs that are routes: a recessed well with the glass lozenge under
 * the active link. Children are router `Link`s that set `data-lz-on` through
 * `activeProps`.
 */
export function NavSeg({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const lz = useRef<HTMLSpanElement>(null);
  const href = useRouterState({ select: (state) => state.location.href });
  useLozenge(box, lz, href);
  return (
    <nav ref={box} aria-label={label} className="o-seg o-ws-nav">
      <span ref={lz} className="o-lz o-thick o-cast" aria-hidden />
      {children}
    </nav>
  );
}

/** Props for a `Link` inside `NavSeg`: marks the active one for the lozenge. */
export const navLinkActive = {
  "data-lz-on": "",
  "aria-current": "page",
} as const;

/**
 * One settings section: a glass panel with a title, an optional line under
 * it and actions on the right, then rows, a list or a form, and an optional
 * footer bar for the section's save button.
 */
export function Section({
  title,
  count,
  description,
  actions,
  footer,
  id,
  flush = false,
  className,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  id?: string;
  /** The body has no side padding: a table or a list of strips. */
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const titleId = useId();
  return (
    <section id={id} className="o-ws-sec-wrap">
      <Panel className={cn("o-ws-sec", className)} labelledBy={titleId}>
        <header className="o-ws-sec-head">
          <div className="o-ws-sec-title">
            <h2 className="o-panel-title" id={titleId}>
              {title}
              {count != null ? <span className="o-count">{count}</span> : null}
            </h2>
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div className="o-ws-sec-actions">{actions}</div> : null}
        </header>
        {children ? (
          <div className={cn("o-ws-sec-body", flush && "o-ws-flush")}>
            {children}
          </div>
        ) : null}
        {footer ? <footer className="o-ws-sec-foot">{footer}</footer> : null}
      </Panel>
    </section>
  );
}

/**
 * One setting: its name and what it does on the left, the control on the
 * right. `field` gives the control a fixed column for text fields; `htmlFor`
 * makes the name the control's label. `hint` and `error` sit under the
 * control, 10px below and in line with its text.
 */
export function Row({
  label,
  description,
  htmlFor,
  field = false,
  hint,
  error,
  hintId,
  labeled = false,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  field?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  /** The hint's (or error's) id, for the control's aria-describedby. */
  hintId?: string;
  /** The control has labels of its own: the name aligns with them. */
  labeled?: boolean;
  children?: ReactNode;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div
      className={cn(
        "o-ws-row",
        field && "o-ws-row-field",
        labeled && "o-ws-row-labeled",
      )}
    >
      <div className="o-ws-row-text">
        <Label className="o-ws-row-label" htmlFor={htmlFor}>
          {label}
        </Label>
        {description ? (
          <div className="o-ws-row-desc">{description}</div>
        ) : null}
      </div>
      {children || hint || error ? (
        <div className="o-ws-row-ctl">
          {children}
          {error ? (
            <p id={hintId} className="o-ws-hint o-ws-error" role="alert">
              {error}
            </p>
          ) : hint ? (
            <p id={hintId} className="o-ws-hint">
              {hint}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A tinted line inside a section: warn, bad, ok or info. */
export function Note({
  tone = "info",
  children,
  action,
}: {
  tone?: "info" | "warn" | "bad" | "ok";
  children: ReactNode;
  action?: ReactNode;
}) {
  const Icon =
    tone === "ok" ? CheckCircleIcon : tone === "info" ? InfoIcon : WarningIcon;
  return (
    <div
      className={cn("o-ws-note", `o-ws-note-${tone}`)}
      role={tone === "bad" ? "alert" : undefined}
    >
      <Icon aria-hidden />
      <div className="o-ws-note-text">{children}</div>
      {action ? <div className="o-ws-note-action">{action}</div> : null}
    </div>
  );
}

/** A failed load inside a section, with a retry. Data already on screen stays. */
export function LoadError({
  error,
  fallback,
  onRetry,
  retrying = false,
}: {
  error?: unknown;
  fallback: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <Note
      tone="bad"
      action={
        onRetry ? (
          <Btn
            variant="quiet"
            size="sm"
            pending={retrying}
            icon={<ArrowClockwiseIcon aria-hidden />}
            onClick={onRetry}
          >
            Retry
          </Btn>
        ) : null
      }
    >
      {error ? getStandardErrorMessage(error, fallback) : fallback}
    </Note>
  );
}

/**
 * A compact message's shape while its section loads, for a list that starts
 * empty: the empty message lands in the same space. `lines` is 1 for a title
 * alone, 2 with a sentence under it.
 */
export function GhostMessage({
  lines = 2,
  label = "Loading",
}: {
  lines?: 1 | 2;
  label?: string;
}) {
  return (
    <div className="o-msg o-compact" role="status" aria-label={label}>
      <span className="o-ic">
        <span className="o-ghost" style={{ width: 16, height: 16 }} />
      </span>
      <h3 className="o-ws-ghost-line">
        <span className="o-ghost" style={{ width: 160 }} />
      </h3>
      {lines === 2 ? (
        <p className="o-ws-ghost-line">
          <span className="o-ghost" style={{ width: 260 }} />
        </p>
      ) : null}
    </div>
  );
}

/** Ghost rows that keep a section's shape while it loads. */
export function GhostRows({
  rows = 3,
  label = "Loading",
}: {
  rows?: number;
  label?: string;
}) {
  const widths = [180, 240, 150, 210, 170, 230];
  return (
    <div className="o-ws-ghosts" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="o-ws-ghost-row">
          <span className="o-ghost" style={{ width: widths[index % 6] }} />
          <span
            className="o-ghost"
            style={{ width: 72 + ((index * 37) % 60) }}
          />
        </div>
      ))}
    </div>
  );
}
