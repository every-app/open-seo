import type { ComponentType, ReactNode } from "react";

/**
 * A page-level message in a strip of glass: what happened, in one or two
 * sentences, and at most one action. Info for news, warn for something that
 * needs attention, bad for a failure.
 */
export function Notice({
  tone = "info",
  icon: Icon,
  title,
  children,
  action,
}: {
  tone?: "info" | "warn" | "bad";
  icon: ComponentType<{ "aria-hidden"?: boolean }>;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="o-page-notice o-panel o-thick o-cast"
      data-tone={tone}
      role={tone === "bad" ? "alert" : "status"}
    >
      <span className="o-page-notice-ic">
        <Icon aria-hidden />
      </span>
      <p>
        <b>{title}</b>
        {children ? <> {children}</> : null}
      </p>
      {action ? <div className="o-page-notice-act">{action}</div> : null}
    </div>
  );
}
