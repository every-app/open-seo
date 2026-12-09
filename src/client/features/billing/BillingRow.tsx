import type { ReactNode } from "react";

/**
 * One setting in a billing section: its name over what is set now, and the
 * action that changes it on the right. A form opened by the action goes in
 * `children`, under the row, so the section stays short until someone edits.
 */
export function BillingRow({
  label,
  summary,
  action,
  children,
}: {
  label: string;
  summary: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="o-ws-row o-ws-billrow">
      <div className="o-ws-row-text">
        <h3 className="o-ws-row-label">{label}</h3>
        <div className="o-ws-row-desc">{summary}</div>
      </div>
      {action ? <div className="o-ws-row-ctl">{action}</div> : null}
      {children ? <div className="o-ws-billrow-more">{children}</div> : null}
    </div>
  );
}
