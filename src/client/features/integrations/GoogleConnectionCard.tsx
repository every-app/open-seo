import { useReadOnly } from "@/client/features/team/readOnly";
import * as React from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { Btn, Panel, SectionMessage } from "@/client/components/optic";
import { GoogleConnectedState } from "@/client/features/integrations/GoogleConnectedState";
import { GoogleDisconnectConfirm } from "@/client/features/integrations/GoogleDisconnectConfirm";
import { GoogleLinkErrorAlert } from "@/client/features/integrations/GoogleLinkErrorAlert";
import { GoogleOAuthSetupWarning } from "@/client/features/integrations/GoogleOAuthSetupWarning";
import { GoogleProjectEmptyState } from "@/client/features/integrations/GoogleProjectEmptyState";
import {
  GooglePropertyPicker,
  type GooglePickerSelection,
} from "@/client/features/integrations/GooglePropertyPicker";
import {
  googleConnectionOptions,
  googleProviders,
  refreshGoogleConnection,
  type GoogleConnection,
  type GoogleProvider,
} from "@/client/features/integrations/googleProviders";
import { useGooglePickerResume } from "@/client/features/integrations/useGooglePickerResume";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { cn } from "cn";

/**
 * Connects one project to Search Console or Google Analytics: link a Google
 * account, pick a property, change it, or disconnect.
 */
export function GoogleConnectionCard(
  props: React.ComponentProps<typeof ConnectionControls>,
) {
  if (useReadOnly()) {
    return (
      <Panel>
        <SectionMessage
          title={`${googleProviders[props.provider].name} isn’t connected`}
        >
          Reports will appear here once an admin connects this project.
        </SectionMessage>
      </Panel>
    );
  }
  return <ConnectionControls {...props} />;
}

function ConnectionControls({
  provider,
  projectId,
  onDismiss,
  dismissLabel = "Dismiss",
  dismissing = false,
  prominent,
  start,
  footer,
  startPicking: openPicker,
  onDone,
  bare,
}: {
  provider: GoogleProvider;
  projectId: string;
  /** Sells the connection with the standard empty state and a primary button. */
  prominent?: boolean;
  /** A page's whole start: the logo and title centred over a primary button. */
  start?: boolean;
  /** Below the connection, inside the card: what connecting brings. */
  footer?: React.ReactNode;
  /** Adds a Dismiss button while the project is not connected. */
  onDismiss?: () => void;
  /** The Dismiss button's text, such as "Back" when it returns to a choice. */
  dismissLabel?: string;
  dismissing?: boolean;
  /** Opens straight into picking a property, to change the connection. */
  startPicking?: boolean;
  /** Called once a property is saved, or the picker is cancelled. */
  onDone?: () => void;
  /** Only the body, for a dialog that gives its own title. */
  bare?: boolean;
}) {
  const config = googleProviders[provider];
  const { Logo } = config;
  const queryClient = useQueryClient();
  const { picking, setPicking, linkAccount, linking } = useGooglePickerResume(
    provider,
    projectId,
    openPicker,
  );
  const [selection, setSelection] =
    React.useState<GooglePickerSelection | null>(null);
  const [confirmingDisconnect, setConfirmingDisconnect] = React.useState(false);
  const titleId = React.useId();

  const connectionOptions = googleConnectionOptions(provider, projectId);
  const connectionKey = connectionOptions.queryKey;
  const connectionQuery = useQuery(connectionOptions);
  const {
    connection,
    connectionUnavailable,
    connected,
    hasGrant,
    canManage,
    needsGoogleOAuthSetup,
  } = connectionState(connectionQuery);

  const showPicker = picking ?? (!connected && hasGrant && canManage);
  const accountsKey = [config.accountsKey, projectId];
  const accountsQuery = useQuery({
    queryKey: accountsKey,
    queryFn: () => config.listAccounts(projectId),
    enabled: Boolean(showPicker && !needsGoogleOAuthSetup),
  });
  const accounts = accountsQuery.data?.accounts ?? [];
  const savedSelection = accountsQuery.data?.selected ?? null;
  const requiresReconnect = accounts.some(
    (account) => account.requiresReconnect,
  );

  React.useEffect(() => {
    if (!requiresReconnect) return;
    void queryClient.invalidateQueries({
      queryKey: googleConnectionOptions(provider, projectId).queryKey,
    });
    if (provider === "gsc")
      void queryClient.invalidateQueries({ queryKey: ["gscGrantStatus"] });
  }, [requiresReconnect, queryClient, provider, projectId]);

  React.useEffect(() => {
    if (picking && connected && !selection && savedSelection)
      setSelection(savedSelection);
  }, [savedSelection, selection, picking, connected]);

  const afterChange = () => {
    refreshGoogleConnection(queryClient, provider, projectId);
    setPicking(false);
  };
  const setPropertyMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (selected: GooglePickerSelection) =>
      config.save(projectId, selected),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        connectionKey,
        (current: GoogleConnection | undefined) =>
          current ? { ...current, ...saved } : current,
      );
      toast.success(`${config.name} connected`);
      afterChange();
      onDone?.();
    },
  });
  const disconnectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: () => config.disconnect(projectId),
    onSuccess: () => {
      toast.success(`${config.name} disconnected from this project`);
      queryClient.setQueryData(
        connectionKey,
        (current: GoogleConnection | undefined) =>
          current ? { ...current, connected: false } : current,
      );
      setSelection(null);
      setConfirmingDisconnect(false);
      afterChange();
    },
  });

  const changingConnection =
    setPropertyMutation.isPending || disconnectMutation.isPending || linking;
  const dismissButton = onDismiss ? (
    <Btn
      variant="quiet"
      size="sm"
      onClick={onDismiss}
      disabled={dismissing || changingConnection}
    >
      {dismissLabel}
    </Btn>
  ) : null;
  const handleConnect = () => void linkAccount(window.location.href);
  const startPicking = () => {
    setPropertyMutation.reset();
    disconnectMutation.reset();
    setSelection(null);
    setPicking(true);
  };
  const changeError = setPropertyMutation.error ?? disconnectMutation.error;

  const body = (
    <div className="o-ws-gcard-body">
      <GoogleLinkErrorAlert provider={provider} />
      {connectionQuery.isPending ? (
        <div
          role="status"
          aria-label="Loading connection"
          className="o-ws-gcard-wait"
        >
          <span className="o-ghost" style={{ width: "62%" }} />
          <span className="o-ghost" style={{ width: 120, height: 28 }} />
        </div>
      ) : connectionUnavailable ? (
        <div className="o-ws-note o-ws-note-bad" role="alert">
          <span className="o-ws-note-text">
            {getStandardErrorMessage(
              connectionQuery.error,
              "Couldn't check this project's connection.",
            )}
          </span>
          <span className="o-ws-note-action">
            <Btn
              variant="quiet"
              size="sm"
              icon={<ArrowClockwiseIcon aria-hidden />}
              pending={connectionQuery.isFetching}
              onClick={() => void connectionQuery.refetch()}
            >
              Retry
            </Btn>
          </span>
        </div>
      ) : needsGoogleOAuthSetup ? (
        <>
          <GoogleOAuthSetupWarning
            integrationName={config.name}
            docsUrl={config.docsUrl}
          />
          <CardActions>{dismissButton}</CardActions>
        </>
      ) : connected && !picking ? (
        <GoogleConnectedState
          property={connection?.property ?? ""}
          detail={connection?.propertyDetail}
          canManageAccounts={hasGrant}
          email={connection?.connectedByEmail}
          onChange={startPicking}
          onDisconnect={() => {
            setPropertyMutation.reset();
            setConfirmingDisconnect(true);
          }}
          disconnecting={disconnectMutation.isPending}
          disabled={linking}
          canManage={canManage}
        />
      ) : showPicker ? (
        <fieldset disabled={changingConnection} className="o-ws-gcard-picker">
          <GooglePropertyPicker
            provider={provider}
            readOnly={!canManage}
            linking={linking}
            loading={accountsQuery.isLoading}
            error={accountsQuery.isError}
            accounts={accounts}
            selection={selection}
            onSelect={setSelection}
            onSave={() => selection && setPropertyMutation.mutate(selection)}
            saving={setPropertyMutation.isPending}
            actions={
              <>
                <Btn
                  variant="quiet"
                  size="sm"
                  disabled={setPropertyMutation.isPending}
                  onClick={() => {
                    setPicking(false);
                    setSelection(null);
                    setPropertyMutation.reset();
                    onDone?.();
                  }}
                >
                  Cancel
                </Btn>
                {connected || bare ? null : dismissButton}
              </>
            }
            onRetry={() => void accountsQuery.refetch()}
            onReconnect={handleConnect}
          />
        </fieldset>
      ) : (
        <GoogleProjectEmptyState
          name={config.name}
          pitch={prominent ? config.pitch : undefined}
          start={start}
          hasGrant={hasGrant}
          canManage={canManage}
          disabled={linking}
          onLink={handleConnect}
          onChoose={startPicking}
        >
          {dismissButton}
        </GoogleProjectEmptyState>
      )}
      {connectionUnavailable ? (
        <CardActions>{dismissButton}</CardActions>
      ) : null}
      <ConnectionChangeError error={changeError} />
      {connectionQuery.isSuccess && !needsGoogleOAuthSetup && !canManage ? (
        <p className="o-ws-gcard-hint">
          Ask an organization owner or admin to change this project&rsquo;s
          connection.
        </p>
      ) : null}
    </div>
  );
  const confirm = (
    <GoogleDisconnectConfirm
      open={confirmingDisconnect}
      name={config.name}
      pending={disconnectMutation.isPending}
      onClose={() => setConfirmingDisconnect(false)}
      onConfirm={() => disconnectMutation.mutate()}
    />
  );
  if (bare)
    return (
      <div className="o-ws-gcard o-ws-gcard-bare">
        {body}
        {confirm}
      </div>
    );

  return (
    <Panel
      className={cn(
        "o-ws-gcard",
        prominent && "o-ws-gcard-prominent",
        start && "o-ws-gcard-start",
      )}
      labelledBy={titleId}
    >
      <header className="o-ws-gcard-head">
        <Logo className="o-ws-gcard-logo" />
        <h2 className="o-panel-title" id={titleId}>
          {start && !connected ? `Connect ${config.title}` : config.title}
        </h2>
        <ConnectionStatus
          hidden={connectionQuery.isPending || connectionUnavailable}
          prominent={prominent || start}
          connected={connected}
          setupRequired={needsGoogleOAuthSetup}
        />
      </header>
      {body}
      {footer}
      {confirm}
    </Panel>
  );
}

/** What the project's connection query says about the connection. */
function connectionState(connectionQuery: UseQueryResult<GoogleConnection>) {
  const connection = connectionQuery.data;
  return {
    connection,
    connectionUnavailable: connectionQuery.isError && !connection,
    connected: Boolean(connection?.connected),
    hasGrant: Boolean(connection?.currentUserHasGrant),
    canManage: connection?.canManage === true,
    needsGoogleOAuthSetup:
      connectionQuery.isSuccess && !connection?.googleOAuthConfigured,
  };
}

/** The card's action row, when there is something to put in it. */
function CardActions({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <div className="o-ws-gcard-actions">{children}</div>;
}

function ConnectionChangeError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="o-ws-note o-ws-note-bad" role="alert">
      <span className="o-ws-note-text">{getStandardErrorMessage(error)}</span>
    </div>
  );
}

function ConnectionStatus({
  hidden,
  prominent,
  connected: linked,
  setupRequired,
}: {
  hidden: boolean;
  prominent?: boolean;
  connected: boolean;
  setupRequired: boolean;
}) {
  // The pitch already says it isn't connected.
  if (hidden || (prominent && !linked && !setupRequired)) return null;
  const connected = linked && !setupRequired;
  return (
    <span
      className="o-ws-status"
      data-tone={connected ? "ok" : setupRequired ? "warn" : undefined}
    >
      {connected
        ? "Connected"
        : setupRequired
          ? "Setup required"
          : "Not connected"}
    </span>
  );
}
