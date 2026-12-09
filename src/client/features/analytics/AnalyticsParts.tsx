import { useEffect, type ReactNode } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Panel } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import { analyticsErrorMessage } from "@/client/features/analytics/analyticsQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import { GhostRows, Note } from "@/client/features/settings/optic/layout";
import { umamiConnectionOptions } from "@/client/features/umami/umamiQueries";

const NOT_CONNECTED_MESSAGES = {
  not_connected: "Umami isn't connected to this project any more.",
  auth: "Umami no longer accepts the saved credentials, or that user can't read this website. Save the connection again in Settings → Integrations.",
  website_not_found:
    "Umami can't find the connected website any more. Choose the website again in Settings → Integrations.",
} as const;

type NotConnectedReason = keyof typeof NOT_CONNECTED_MESSAGES;

/**
 * A read answered `connected: false` while the cached connection still says
 * connected (another member disconnected, or Umami refused the credentials).
 * Says why, and refreshes the connection so the page shows the connect card
 * when the project is no longer connected.
 */
export function AnalyticsConnectionLost({
  projectId,
  reason,
}: {
  projectId: string;
  reason: NotConnectedReason;
}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.invalidateQueries({
      queryKey: umamiConnectionOptions(projectId).queryKey,
    });
  }, [queryClient, projectId]);
  return <Note tone="bad">{NOT_CONNECTED_MESSAGES[reason]}</Note>;
}

type LiveAnswer =
  | { connected: true }
  | { connected: false; reason: NotConnectedReason };

function isConnected<T extends LiveAnswer>(
  answer: T,
): answer is Extract<T, { connected: true }> {
  return answer.connected;
}

/**
 * The loading, error and connection-lost states every live read shares;
 * `children` renders the connected answer. The states are padded to sit in a
 * panel; `frame="panel"` gives them a panel of their own (for an answer that
 * renders several panels) and `frame="none"` leaves them bare (in a sheet).
 */
export function LiveRead<T extends LiveAnswer>({
  projectId,
  query,
  fallback,
  frame = "pad",
  children,
}: {
  projectId: string;
  query: UseQueryResult<T, unknown>;
  fallback: string;
  frame?: "pad" | "panel" | "none";
  children: (data: Extract<T, { connected: true }>) => ReactNode;
}) {
  const data = query.data;
  if (data && isConnected(data)) return <>{children(data)}</>;
  const state =
    query.isError && !data ? (
      <QueryError
        cause={query.error}
        fallback={analyticsErrorMessage(query.error, fallback)}
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    ) : !data ? (
      <GhostRows rows={4} />
    ) : (
      <AnalyticsConnectionLost
        projectId={projectId}
        reason={data.connected ? "not_connected" : data.reason}
      />
    );
  if (frame === "none") return state;
  if (frame === "panel")
    return (
      <Panel>
        <div className="fk-pad">{state}</div>
      </Panel>
    );
  return <div className="fk-pad">{state}</div>;
}

/** A ranked list with proportional bars, for short breakdowns. */
export function BarList({
  rows,
  format = formatCount,
  empty = "Nothing recorded in this range.",
  onSelect,
}: {
  rows: Array<{ label: string; value: number; hint?: string }>;
  format?: (value: number) => string;
  empty?: string;
  onSelect?: (label: string) => void;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (rows.length === 0) {
    return <p className="fk-text">{empty}</p>;
  }
  return (
    <ul className="fk-bars">
      {rows.map((row) => {
        const content = (
          <>
            <i aria-hidden style={{ width: `${(row.value / max) * 100}%` }} />
            <span title={row.label}>
              {row.label || "(none)"}
              {row.hint ? <small>{row.hint}</small> : null}
            </span>
            <b>{format(row.value)}</b>
          </>
        );
        return (
          <li key={row.label}>
            {onSelect ? (
              <button
                type="button"
                className="fk-bar"
                onClick={() => onSelect(row.label)}
              >
                {content}
              </button>
            ) : (
              <div className="fk-bar">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A titled panel inside a tab, with an optional line under the title. */
export function Section({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Panel>
      <header className="o-res-head">
        <h2 className="o-panel-title">{title}</h2>
        <span className="o-grow" />
        {action}
        {description ? <p className="fk-head-note">{description}</p> : null}
      </header>
      {children}
    </Panel>
  );
}
