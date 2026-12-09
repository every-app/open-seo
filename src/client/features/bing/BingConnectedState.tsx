import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Btn, ConfirmAction, Switch } from "@/client/components/optic";
import {
  bingConnectionOptions,
  bingErrorMessage,
  bingProjectKey,
} from "@/client/features/bing/bingQueries";
import { BingSyncProblemAlert } from "@/client/features/bing/BingConnectionNotices";
import { BingSyncNowButton } from "@/client/features/bing/BingSyncNowButton";
import { formatRelativeTime } from "@/client/lib/relative-time";
import {
  disconnectBing,
  setBingSyncEnabled,
  type getBingConnection,
} from "@/serverFunctions/bing";

type BingConnection = Awaited<ReturnType<typeof getBingConnection>>;

const countFormat = new Intl.NumberFormat("en-US");

function nextSyncLabel(nextSyncAt: string | null): string | null {
  if (!nextSyncAt) return null;
  return Date.parse(nextSyncAt) <= Date.now()
    ? "Next sync: within a few minutes"
    : `Next sync ${formatRelativeTime(nextSyncAt)}`;
}

/** The connected site, its sync status and the actions on it. */
export function BingConnectedState({
  projectId,
  connection,
  onChangeSite,
}: {
  projectId: string;
  connection: BingConnection;
  onChangeSite: () => void;
}) {
  const queryClient = useQueryClient();
  const switchId = useId();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const { canManage } = connection;

  const toggleSync = useMutation({
    mutationFn: (enabled: boolean) =>
      setBingSyncEnabled({ data: { projectId, enabled } }),
    onError: (error) => {
      toast.error(bingErrorMessage(error, "Couldn't change the daily sync."));
    },
    onSuccess: ({ syncEnabled }) => {
      toast.success(
        syncEnabled ? "Daily Bing sync turned on" : "Daily Bing sync paused",
      );
      void queryClient.invalidateQueries({
        queryKey: bingConnectionOptions(projectId).queryKey,
      });
    },
  });

  const disconnect = useMutation({
    mutationFn: () => disconnectBing({ data: { projectId } }),
    onSuccess: () => {
      setConfirmingDisconnect(false);
      toast.success("Bing Webmaster Tools disconnected from this project");
      void queryClient.invalidateQueries({
        queryKey: bingProjectKey(projectId),
      });
    },
  });

  const lastSync = connection.lastSyncedAt
    ? `Last synced ${formatRelativeTime(connection.lastSyncedAt)}`
    : "Not synced yet. The first sync starts within a few minutes of connecting.";
  const nextSync = connection.syncEnabled
    ? nextSyncLabel(connection.nextSyncAt)
    : "Daily sync is paused";

  return (
    <>
      <div className="o-ws-gcard-prop">
        <p className="o-ws-gcard-prop-name">{connection.siteUrl}</p>
        <p className="o-ws-gcard-prop-meta">
          {connection.connectedBy ? (
            <span>
              Connected by{" "}
              {connection.connectedByCurrentUser
                ? "you"
                : connection.connectedBy}
            </span>
          ) : null}
          <span>
            {lastSync}
            {nextSync ? ` · ${nextSync}` : ""}
          </span>
          {connection.quota ? (
            <span>
              URL submissions left:{" "}
              {countFormat.format(connection.quota.dailyRemaining ?? 0)} today,{" "}
              {countFormat.format(connection.quota.monthlyRemaining ?? 0)} this
              month
            </span>
          ) : null}
        </p>
      </div>

      <BingSyncProblemAlert connection={connection} />

      {canManage ? (
        <>
          <div className="o-toggle-row">
            <span>
              <b id={switchId}>Sync Bing data every day</b>
            </span>
            <Switch
              aria-labelledby={switchId}
              checked={connection.syncEnabled}
              disabled={toggleSync.isPending}
              onCheckedChange={(checked) => toggleSync.mutate(checked)}
            />
          </div>
          <div className="o-ws-gcard-actions">
            <Btn
              variant="quiet"
              size="sm"
              className="o-ws-quiet-danger"
              onClick={() => setConfirmingDisconnect(true)}
            >
              Disconnect project
            </Btn>
            <Btn size="sm" onClick={onChangeSite}>
              {connection.connectorKeyMissing
                ? "Reconnect"
                : "Change site or key"}
            </Btn>
            <BingSyncNowButton
              projectId={projectId}
              disabled={connection.connectorKeyMissing}
            />
          </div>
        </>
      ) : null}

      {confirmingDisconnect ? (
        <ConfirmAction
          title="Disconnect Bing Webmaster Tools?"
          confirmLabel="Disconnect"
          pending={disconnect.isPending}
          onConfirm={() => disconnect.mutate()}
          onClose={() => setConfirmingDisconnect(false)}
        >
          OpenSEO stops syncing {connection.siteUrl}. The history synced so far
          stays, and comes back if you connect the same site again.
        </ConfirmAction>
      ) : null}
    </>
  );
}
