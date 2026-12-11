import type { ComponentType, ReactNode } from "react";
import { cn } from "cn";

/** A thick glass slab: frosted face, cast shadow. */
export function Panel({
  children,
  className,
  labelledBy,
  as: Tag = "section",
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
  as?: "section" | "div" | "article" | "main";
}) {
  return (
    <Tag
      className={cn("o-panel o-thick o-cast", className)}
      aria-labelledby={labelledBy}
    >
      {children}
    </Tag>
  );
}

/**
 * The header row of a panel: a title with a muted count, then whatever sits
 * on the left (filters, chips), a spacer, and actions on the right.
 */
export function PanelHead({
  id,
  title,
  count,
  children,
  actions,
}: {
  id?: string;
  title: ReactNode;
  count?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="o-res-head">
      <h2 className="o-panel-title" id={id}>
        {title}
        {count != null ? <span className="o-count">{count}</span> : null}
      </h2>
      {children}
      <span className="o-grow" />
      {actions}
    </header>
  );
}

/**
 * A message that takes a section's place: empty, error, waiting or
 * out-of-credits. One icon, a short title, one or two sentences, one action.
 */
export function SectionMessage({
  icon: Icon,
  tone = "neutral",
  title,
  children,
  actions,
  compact = false,
  divider = false,
  size,
  titleId,
}: {
  icon?: ComponentType<{ "aria-hidden"?: boolean }>;
  tone?: "neutral" | "ok" | "warn" | "bad";
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  /** Draw a hairline above, when the message follows a panel head. */
  divider?: boolean;
  /** "page": the first-run message that is a page's main content. */
  size?: "page";
  /** For the panel's aria-labelledby. */
  titleId?: string;
}) {
  return (
    <div
      className={cn(
        "o-msg",
        compact && "o-compact",
        divider && "o-msg-divider",
        size === "page" && "o-msg-page",
      )}
      role={tone === "bad" ? "alert" : undefined}
    >
      {Icon ? (
        <span
          className={cn(
            "o-ic",
            tone === "ok" && "o-ok",
            tone === "warn" && "o-warn",
            tone === "bad" && "o-bad",
          )}
        >
          <Icon aria-hidden />
        </span>
      ) : null}
      <h3 id={titleId}>{title}</h3>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="o-actions">{actions}</div> : null}
    </div>
  );
}

/**
 * What a feature does, in a row of numbered steps under a first-run
 * `SectionMessage size="page"`. Step titles start on the message's text edge;
 * phones stack the steps.
 */
export function StartSteps({
  steps,
}: {
  steps: readonly { title: string; body: ReactNode }[];
}) {
  return (
    <ol className="o-start-steps">
      {steps.map((step) => (
        <li key={step.title}>
          <b>{step.title}</b>
          <span>{step.body}</span>
        </li>
      ))}
    </ol>
  );
}
