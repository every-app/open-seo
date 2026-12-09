import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BING_NOT_CONNECTED_MESSAGES,
  bingConnectionOptions,
} from "@/client/features/bing/bingQueries";
import { Note } from "@/client/features/settings/optic/layout";

/** Why syncing stopped or failed, for the connection card and the Insights
 *  page header. Nothing when the last sync went fine. */
export function BingSyncProblemAlert({
  connection,
}: {
  connection: {
    canManage: boolean;
    connectorKeyMissing: boolean;
    lastSyncError: string | null;
    outage: { message: string } | null;
  };
}) {
  if (connection.connectorKeyMissing) {
    return (
      <Note tone="warn">
        <p className="font-medium">Syncing has stopped</p>
        <p>
          The API key this site was connected with has been removed.{" "}
          {connection.canManage
            ? "Save your own key and choose the site again to resume syncing."
            : "Ask an owner or admin to reconnect Bing Webmaster Tools."}
        </p>
      </Note>
    );
  }
  if (connection.outage) {
    // Deployment-wide, and it supersedes the last sync's error, which says
    // the same thing.
    return (
      <Note tone="warn">
        <p className="font-medium">Bing can&rsquo;t be reached right now</p>
        <p className="break-words">
          {connection.outage.message} Syncs and URL submissions resume on their
          own.
        </p>
      </Note>
    );
  }
  if (connection.lastSyncError) {
    return (
      <Note tone="warn">
        <p className="font-medium">The last sync had a problem</p>
        <p className="break-words">{connection.lastSyncError}</p>
      </Note>
    );
  }
  return null;
}

/**
 * A Bing read answered `connected: false` (another member disconnected the
 * project, or Bing stopped accepting the key) while the cached connection
 * still says connected. Says why, and refreshes the connection so the page
 * shows the connect card when the project is no longer connected.
 */
export function BingConnectionLost({
  projectId,
  reason = "not_connected",
}: {
  projectId: string;
  reason?: keyof typeof BING_NOT_CONNECTED_MESSAGES;
}) {
  const queryClient = useQueryClient();
  useEffect(() => {
    void queryClient.invalidateQueries({
      queryKey: bingConnectionOptions(projectId).queryKey,
    });
  }, [queryClient, projectId]);
  return <Note tone="bad">{BING_NOT_CONNECTED_MESSAGES[reason]}</Note>;
}
