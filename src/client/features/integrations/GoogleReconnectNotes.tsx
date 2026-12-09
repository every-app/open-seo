import type { ReactNode } from "react";
import { WarningIcon } from "@phosphor-icons/react";
import { Btn } from "@/client/components/optic";
import type { GoogleConnection } from "@/client/features/integrations/googleProviders";

/** Google revoked or expired the grant behind the connection: the project
 *  keeps its property, but no data loads until that account reconnects. */
export function ExpiredGrantAlert({
  name,
  connection,
  disabled,
  onReconnect,
}: {
  name: string;
  connection: GoogleConnection | undefined;
  disabled: boolean;
  onReconnect: () => void;
}) {
  if (!connection?.requiresReconnect) return null;
  return (
    <ReconnectNote
      label={`Reconnect ${name}`}
      canManage={connection.canManage}
      disabled={disabled}
      onReconnect={onReconnect}
    >
      Google no longer accepts OpenSEO&apos;s access to {name}: the
      authorization expired or was revoked. Reconnect{" "}
      {connection.connectedByEmail ??
        "the Google account that connected this project"}{" "}
      to load its data again.
    </ReconnectNote>
  );
}

/** A Search Console grant from before OpenSEO asked for write access: reads
 *  work, but submitting sitemaps needs one reconnect. An expired grant shows
 *  ExpiredGrantAlert instead; its reconnect asks for write access too. */
export function ReadOnlySearchConsoleAlert({
  connection,
  disabled,
  onReconnect,
}: {
  connection: GoogleConnection | undefined;
  disabled: boolean;
  onReconnect: () => void;
}) {
  if (connection?.canSubmitSitemaps !== false || connection.requiresReconnect)
    return null;
  return (
    <ReconnectNote
      label="Reconnect Search Console"
      canManage={connection.canManage}
      disabled={disabled}
      onReconnect={onReconnect}
    >
      Search Console is connected with read-only access. Reconnect the Google
      account that connected this project to let OpenSEO submit sitemaps.
    </ReconnectNote>
  );
}

function ReconnectNote({
  label,
  canManage,
  disabled,
  onReconnect,
  children,
}: {
  label: string;
  canManage: boolean;
  disabled: boolean;
  onReconnect: () => void;
  children: ReactNode;
}) {
  return (
    <div className="o-ws-note" role="status">
      <WarningIcon aria-hidden />
      <span className="o-ws-note-text">{children}</span>
      {canManage ? (
        <span className="o-ws-note-action">
          <Btn size="sm" disabled={disabled} onClick={onReconnect}>
            {label}
          </Btn>
        </span>
      ) : null}
    </div>
  );
}
