import { useId, useState, type ReactNode } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowClockwiseIcon, WarningIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { PosthogLogo } from "@/client/features/analytics/PosthogLogo";
import {
  CredentialsForm,
  ProjectPicker,
  type Lookup,
} from "@/client/features/analytics/PosthogSetupForms";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  disconnectPosthog,
  getPosthogConnection,
} from "@/serverFunctions/posthog";

export const posthogConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["posthogConnection", projectId],
    queryFn: () => getPosthogConnection({ data: { projectId } }),
  });

/** Queries to refresh after the project's analytics source changes. */
const analyticsDependentKeys = (projectId: string) => [
  ["analyticsSources", projectId],
  ["dashboardActivation", projectId],
  ["dashboardAnalyticsReport", projectId],
  ["posthogConnection", projectId],
];

export function PosthogConnectionCard({
  projectId,
  secondaryAction,
  startEditing = false,
  onDone,
  bare,
}: {
  projectId: string;
  /** Opens straight into changing the saved connection. */
  startEditing?: boolean;
  /** Called once a project is saved, or a change is cancelled. */
  onDone?: () => void;
  /** Only the body, for a dialog that gives its own title. */
  bare?: boolean;
  /** A button beside the setup form's own, such as going back to the provider choice. */
  secondaryAction?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const connectionQuery = useQuery(posthogConnectionOptions(projectId));
  const connection = connectionQuery.data;
  const [editing, setEditing] = useState(startEditing);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  const afterChange = () => {
    for (const queryKey of analyticsDependentKeys(projectId))
      void queryClient.invalidateQueries({ queryKey });
    setEditing(false);
    setLookup(null);
  };
  const disconnectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: () => disconnectPosthog({ data: { projectId } }),
    onSuccess: () => {
      toast.success("PostHog disconnected from this project");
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
        connection?.keyOnGateway ? (
          <SetupWarning title="PostHog isn't set up on your Every App gateway.">
            An owner or admin adds a PostHog personal API key with{" "}
            <code>pnpm everyapp secret set POSTHOG_PERSONAL_API_KEY</code>.
          </SetupWarning>
        ) : (
          <SetupWarning title="BETTER_AUTH_SECRET not set.">
            Set BETTER_AUTH_SECRET to a random string of at least 32 characters
            on this OpenSEO deployment. It encrypts saved PostHog API keys.
          </SetupWarning>
        )
      ) : !canManage ? (
        <>
          {connected ? <ConnectedSummary connection={connection} /> : null}
          <p className="o-ws-gcard-hint">
            Ask an organization owner or admin to{" "}
            {connected ? "change" : "connect"} PostHog for this project.
          </p>
        </>
      ) : showSetup && lookup ? (
        <ProjectPicker
          projectId={projectId}
          lookup={lookup}
          onBack={() => setLookup(null)}
          onConnected={() => {
            toast.success("PostHog connected");
            afterChange();
            onDone?.();
          }}
        />
      ) : showSetup ? (
        <CredentialsForm
          projectId={projectId}
          keyOnGateway={connection.keyOnGateway}
          onFound={setLookup}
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
              Disconnect project
            </Btn>
            <Btn size="sm" onClick={() => setEditing(true)}>
              {connection.keyOnGateway
                ? "Change project"
                : "Change project or key"}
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
      title="Disconnect PostHog?"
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
      OpenSEO stops reading PostHog for this project.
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
        <PosthogLogo className="o-ws-gcard-logo" />
        <h2 className="o-panel-title" id={titleId}>
          PostHog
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

function ConnectedSummary({
  connection,
}: {
  connection: {
    projectName: string | null;
    host: string | null;
    apiKeyHint: string | null;
  };
}) {
  return (
    <div className="o-ws-gcard-prop">
      <p className="o-ws-gcard-prop-name">{connection.projectName}</p>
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
