import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowsLeftRightIcon, PlugsIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, GlassDialog, Panel } from "@/client/components/optic";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/client/components/ui/dropdown-menu";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { GoogleDisconnectConfirm } from "@/client/features/integrations/GoogleDisconnectConfirm";
import {
  IntegrationMenu,
  IntegrationRow,
} from "@/client/features/integrations/IntegrationRow";
import { getGoogleLinkError } from "@/client/features/integrations/googleLinkError";
import {
  googleConnectionOptions,
  googleProviders,
  refreshGoogleConnection,
  type GoogleConnection,
} from "@/client/features/integrations/googleProviders";
import { useGoogleConnect } from "@/client/features/integrations/useGoogleConnect";
import { googlePickerPending } from "@/client/features/integrations/useGooglePickerResume";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

const { title, name, Logo, disconnect } = googleProviders.gsc;

/** The project's Search Console connection, first on the Integrations tab. */
export function SearchConsoleSettings({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const labelId = useId();
  const connectionQuery = useQuery(googleConnectionOptions("gsc", projectId));
  const connection = connectionQuery.data;
  // Back from Google's consent screen: reopen setup so the property picker
  // resumes, or says what went wrong.
  const [settingUp, setSettingUp] = useState(
    () =>
      googlePickerPending("gsc", projectId) ||
      getGoogleLinkError("gsc") !== null,
  );
  const [disconnecting, setDisconnecting] = useState(false);
  const openSetup = () => setSettingUp(true);
  const { connect, connecting } = useGoogleConnect("gsc", projectId, openSetup);
  const disconnectMutation = useMutation({
    // Shown in the confirmation, which stays open on failure.
    meta: { errorToast: false },
    mutationFn: () => disconnect(projectId),
    onSuccess: () => {
      toast.success(`${name} disconnected from this project`);
      setDisconnecting(false);
      refreshGoogleConnection(queryClient, "gsc", projectId);
    },
  });

  const connected = Boolean(connection?.connected);
  const canManage = connection?.canManage === true;

  let detail: ReactNode = "Clicks, impressions and rankings from Google.";
  if (connection && connected)
    detail = (
      <>
        <span>{connection.property ?? connection.propertyDetail}</span>
        <span>{connection.connectedByEmail}</span>
      </>
    );
  else if (connection && !canManage)
    detail = "Ask an organization owner or admin to connect it.";

  return (
    <section id="search-console" className="o-ws-sec-wrap">
      <Panel className="o-ws-sec" labelledBy={labelId}>
        <IntegrationRow
          nameId={labelId}
          logo={<Logo aria-hidden />}
          name={title}
          heading="h2"
          loading={connectionQuery.isPending}
          problem={connectionQuery.isError && !connection}
          detail={
            connectionQuery.isError && !connection
              ? getStandardErrorMessage(
                  connectionQuery.error,
                  "Couldn't check this project's connection.",
                )
              : detail
          }
        >
          {!connection ? (
            <Btn
              size="sm"
              pending={connectionQuery.isFetching}
              onClick={() => void connectionQuery.refetch()}
            >
              Retry
            </Btn>
          ) : (
            <SearchConsoleActions
              connection={connection}
              connecting={connecting}
              onConnect={connect}
              onChange={openSetup}
              onDisconnect={() => {
                disconnectMutation.reset();
                setDisconnecting(true);
              }}
            />
          )}
        </IntegrationRow>
      </Panel>
      {settingUp ? (
        <GlassDialog
          title={
            connection && !canManage
              ? "Manage Google accounts"
              : connected
                ? `${name}: change property`
                : `Connect ${name}`
          }
          onClose={() => setSettingUp(false)}
        >
          <GoogleConnectionCard
            provider="gsc"
            projectId={projectId}
            bare
            prominent
            startPicking={connected || connection?.currentUserHasGrant}
            onDismiss={() => setSettingUp(false)}
            dismissLabel="Cancel"
            onDone={() => setSettingUp(false)}
          />
        </GlassDialog>
      ) : null}
      <GoogleDisconnectConfirm
        open={disconnecting}
        name={name}
        pending={disconnectMutation.isPending}
        error={disconnectMutation.error}
        onClose={() => setDisconnecting(false)}
        onConfirm={() => disconnectMutation.mutate()}
      />
    </section>
  );
}

function SearchConsoleActions({
  connection,
  connecting,
  onConnect,
  onChange,
  onDisconnect,
}: {
  connection: GoogleConnection;
  connecting: boolean;
  onConnect: () => void;
  onChange: () => void;
  onDisconnect: () => void;
}) {
  const { connected, canManage, currentUserHasGrant } = connection;
  if (!connected && canManage)
    return (
      <Btn
        size="sm"
        aria-label={`Connect ${title}`}
        pending={connecting}
        onClick={onConnect}
      >
        Connect
      </Btn>
    );
  return (
    <>
      <span className="o-ws-status" data-tone={connected ? "ok" : undefined}>
        {connected ? "Connected" : "Not connected"}
      </span>
      {canManage || currentUserHasGrant ? (
        <IntegrationMenu name={title}>
          <DropdownMenuItem onClick={onChange}>
            <ArrowsLeftRightIcon />
            {canManage
              ? "Change property or account"
              : "Manage Google accounts"}
          </DropdownMenuItem>
          {canManage ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDisconnect}>
                <PlugsIcon />
                Disconnect
              </DropdownMenuItem>
            </>
          ) : null}
        </IntegrationMenu>
      ) : null}
    </>
  );
}
