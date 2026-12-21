import type { ReactNode } from "react";
import { DotsThreeIcon } from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";

/**
 * One integration: its logo and name, one line under them, and on the right a
 * status or an action. Setup opens in a dialog, so a row never expands.
 */
export function IntegrationRow({
  id,
  logo,
  name,
  nameId,
  detail,
  problem = false,
  heading: Heading = "h3",
  loading = false,
  children,
}: {
  id?: string;
  logo: ReactNode;
  name: string;
  /** The name's id, for a panel labelled by it. */
  nameId?: string;
  /** What it reads once connected, or what connecting brings. Two facts are
   *  two spans. */
  detail?: ReactNode;
  /** The detail says what is wrong. */
  problem?: boolean;
  /** h2 for a row that is its own section. */
  heading?: "h2" | "h3";
  /** Holds the action's place while the connection loads. */
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <div id={id} className="o-ws-int">
      {logo}
      <div className="o-ws-int-text">
        <Heading id={nameId}>{name}</Heading>
        {detail ? <p data-bad={problem ? "" : undefined}>{detail}</p> : null}
      </div>
      <div className="o-ws-int-side">
        {loading ? (
          <span role="status" aria-label={`Loading ${name}`}>
            <span className="o-ghost" style={{ width: 72, height: 28 }} />
          </span>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/** The "…" menu of what can be done with a saved connection. */
export function IntegrationMenu({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn"
            aria-label={`Actions for ${name}`}
          />
        }
      >
        <DotsThreeIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
