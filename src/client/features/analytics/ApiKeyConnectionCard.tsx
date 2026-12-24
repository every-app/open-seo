import { useId, useState, type ComponentType, type ReactNode } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { ArrowClockwiseIcon, WarningIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  ANALYTICS_PROVIDER_LABELS,
  type ApiKeyAnalyticsProvider,
} from "@/shared/analytics";

/** What an API-key provider's connection query returns. */
type ApiKeyConnection = {
  connected: boolean;
  canManage: boolean;
  /** Behind an Every App gateway, which holds the key. */
  keyOnGateway: boolean;
  /** The gateway holds a key, or this install can encrypt one. */
  ready: boolean;
  host: string | null;
  siteName: string | null;
  apiKeyHint: string | null;
};

/** A provider's setup steps: from the address and key to a saved site. */
export type ApiKeySetupProps = {
  projectId: string;
  keyOnGateway: boolean;
  /** A button beside the first step's own, such as Cancel or Back. */
  secondaryAction?: ReactNode;
  onConnected: () => void;
};

/** Queries to refresh after the project's analytics source changes. */
const analyticsDependentKeys = (projectId: string) => [
  ["analyticsSources", projectId],
  ["dashboardActivation", projectId],
  ["dashboardAnalyticsReport", projectId],
];

/**
 * Connects one project to a site of an API-key analytics provider: set it
 * up, see what's saved, change it, or disconnect.
 */
export function ApiKeyConnectionCard({
  provider,
  Logo,
  connectionOptions,
  disconnect,
  gatewaySettings,
  Setup,
  projectId,
  secondaryAction,
  startEditing = false,
  onDone,
  bare,
}: {
  provider: ApiKeyAnalyticsProvider;
  Logo: ComponentType<{ className?: string }>;
  connectionOptions: (
    projectId: string,
  ) => UseQueryOptions<ApiKeyConnection, Error, ApiKeyConnection, string[]>;
  disconnect: (projectId: string) => Promise<unknown>;
  /** The gateway settings this provider needs: its key, and any host. Null
   *  when an Every App gateway can't hold its key. */
  gatewaySettings: string[] | null;
  Setup: ComponentType<ApiKeySetupProps>;
  projectId: string;
  /** Opens straight into changing the saved connection. */
  startEditing?: boolean;
  /** Called once a site is saved, or a change is cancelled. */
  onDone?: () => void;
  /** Only the body, for a dialog that gives its own title. */
  bare?: boolean;
  /** A button beside the setup form's own, such as going back to the provider choice. */
  secondaryAction?: ReactNode;
}) {
  const { name, siteNoun } = ANALYTICS_PROVIDER_LABELS[provider];
  const queryClient = useQueryClient();
  const options = connectionOptions(projectId);
  const connectionQuery = useQuery(options);
  const connection = connectionQuery.data;
  const [editing, setEditing] = useState(startEditing);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const titleId = useId();

  const afterChange = () => {
    for (const queryKey of [
      ...analyticsDependentKeys(projectId),
      options.queryKey,
    ])
      void queryClient.invalidateQueries({ queryKey });
    setEditing(false);
  };
  const disconnectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: () => disconnect(projectId),
    onSuccess: () => {
      toast.success(`${name} disconnected from this project`);
      setConfirmingDisconnect(false);
      afterChange();
    },
  });

  const connected = Boolean(connection?.connected);
  const canManage = connection?.canManage === true;
  const showSetup = !connected || editing;

  const body = (
    <div className="o-ws-gcard-body">
      {connectionQuery.isPending ? (
        <div
          role="status"
          aria-label="Loading connection"
          className="o-ws-gcard-wait"
        >
          <span className="o-ghost" style={{ width: "62%" }} />
          <span className="o-ghost" style={{ width: 120, height: 28 }} />
        </div>
      ) : connectionQuery.isError ? (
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
      ) : !connection?.ready ? (
        connection?.keyOnGateway && !gatewaySettings ? (
          <SetupWarning title={`${name} isn't available on Every App yet.`}>
            An Every App gateway can&rsquo;t hold a {name} API key. Connect
            another analytics provider instead.
          </SetupWarning>
        ) : connection?.keyOnGateway && gatewaySettings ? (
          <SetupWarning
            title={`${name} isn't set up on your Every App gateway.`}
          >
            An owner or admin adds a {name} API key with{" "}
            <code>pnpm everyapp secret set {gatewaySettings.join(" ")}</code>.
          </SetupWarning>
        ) : (
          <SetupWarning title="BETTER_AUTH_SECRET not set.">
            Set BETTER_AUTH_SECRET to a random string of at least 32 characters
            on this OpenSEO deployment. It encrypts saved {name} API keys.
          </SetupWarning>
        )
      ) : !canManage ? (
        <>
          {connected ? <ConnectedSummary connection={connection} /> : null}
          <p className="o-ws-gcard-hint">
            Ask an organization owner or admin to{" "}
            {connected ? "change" : "connect"} {name} for this project.
          </p>
        </>
      ) : showSetup ? (
        <Setup
          projectId={projectId}
          keyOnGateway={connection.keyOnGateway}
          onConnected={() => {
            toast.success(`${name} connected`);
            afterChange();
            onDone?.();
          }}
          secondaryAction={
            editing ? (
              <Btn
                variant="quiet"
                onClick={() => {
                  setEditing(false);
                  onDone?.();
                }}
              >
                Cancel
              </Btn>
            ) : (
              secondaryAction
            )
          }
        />
      ) : (
        <>
          <ConnectedSummary connection={connection} />
          <div className="o-ws-gcard-actions">
            <Btn
              variant="quiet"
              size="sm"
              className="o-ws-quiet-danger"
              onClick={() => {
                disconnectMutation.reset();
                setConfirmingDisconnect(true);
              }}
            >
              Disconnect {siteNoun}
            </Btn>
            <Btn size="sm" onClick={() => setEditing(true)}>
              {connection.keyOnGateway
                ? `Change ${siteNoun}`
                : `Change ${siteNoun} or key`}
            </Btn>
          </div>
        </>
      )}
      {secondaryAction &&
      !connectionQuery.isPending &&
      (connectionQuery.isError || !connection?.ready || !canManage) ? (
        <div className="o-ws-gcard-actions">{secondaryAction}</div>
      ) : null}
    </div>
  );
  const confirm = confirmingDisconnect ? (
    <ConfirmAction
      title={`Disconnect ${name}?`}
      confirmLabel="Disconnect"
      pending={disconnectMutation.isPending}
      onClose={() => setConfirmingDisconnect(false)}
      onConfirm={() => disconnectMutation.mutate()}
      extra={
        disconnectMutation.error ? (
          <p role="alert" className="o-ws-hint o-ws-error">
            {getStandardErrorMessage(disconnectMutation.error)}
          </p>
        ) : null
      }
    >
      OpenSEO stops reading {name} for this project.
    </ConfirmAction>
  ) : null;

  if (bare)
    return (
      <div className="o-ws-gcard o-ws-gcard-bare">
        {body}
        {confirm}
      </div>
    );
  return (
    <Panel className="o-ws-gcard" labelledBy={titleId}>
      <header className="o-ws-gcard-head">
        <Logo className="o-ws-gcard-logo" />
        <h2 className="o-panel-title" id={titleId}>
          {name}
        </h2>
        {connectionQuery.isSuccess && connected ? (
          <span className="o-ws-status" data-tone="ok">
            Connected
          </span>
        ) : null}
      </header>
      {body}
      {confirm}
    </Panel>
  );
}

function ConnectedSummary({ connection }: { connection: ApiKeyConnection }) {
  return (
    <div className="o-ws-gcard-prop">
      <p className="o-ws-gcard-prop-name">{connection.siteName}</p>
      <p className="o-ws-gcard-prop-meta">
        <span>{connection.host}</span>
        {connection.apiKeyHint ? (
          <span>Key ending {connection.apiKeyHint}</span>
        ) : null}
      </p>
    </div>
  );
}

function SetupWarning({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="o-ws-note o-ws-note-warn">
      <WarningIcon aria-hidden />
      <div className="o-ws-note-text">
        <p>
          <b>{title}</b> {children}
        </p>
      </div>
    </div>
  );
}
