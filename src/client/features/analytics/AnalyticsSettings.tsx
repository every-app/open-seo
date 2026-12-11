import { useState, type ReactNode } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowsLeftRightIcon,
  CaretRightIcon,
  ChartLineIcon,
  CheckCircleIcon,
  DotsThreeIcon,
  PlugsIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  Btn,
  ConfirmAction,
  DataGrid,
  GlassDialog,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { AnalyticsProviderCard } from "@/client/features/analytics/AnalyticsProviderCard";
import { ANALYTICS_PROVIDERS } from "@/client/features/analytics/analyticsProviders";
import { googlePickerPending } from "@/client/features/integrations/useGooglePickerResume";
import {
  GhostRows,
  LoadError,
  Section,
} from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  ANALYTICS_PROVIDER_ORDER,
  AnalyticsProvider,
} from "@/shared/analytics";
import {
  getProjectAnalyticsSources,
  setActiveAnalyticsProvider,
} from "@/serverFunctions/analytics";

type Sources = Awaited<ReturnType<typeof getProjectAnalyticsSources>>;
type ConnectedSource = Sources["connected"][number];

/**
 * What the connect dialog shows: the provider choice (no provider yet), a
 * provider's setup, or a change to a saved connection.
 */
type DialogState = { provider: AnalyticsProvider | null; editing: boolean };

export const analyticsSourcesOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["analyticsSources", projectId],
    queryFn: () => getProjectAnalyticsSources({ data: { projectId } }),
  });

/**
 * The project's connected analytics providers and which one is active, the
 * one the dashboard and agents read. Connecting and changing a provider happen
 * in a dialog.
 */
export function AnalyticsSettings({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const sourcesQuery = useQuery(analyticsSourcesOptions(projectId));
  // Back from Google's consent screen: reopen GA4's setup so its property
  // picker resumes.
  const [dialog, setDialog] = useState<DialogState | null>(() =>
    googlePickerPending("ga4", projectId)
      ? { provider: AnalyticsProvider.GoogleAnalytics, editing: false }
      : null,
  );
  const [disconnecting, setDisconnecting] = useState<AnalyticsProvider | null>(
    null,
  );

  const refresh = () => {
    for (const queryKey of [
      ["analyticsSources", projectId],
      ["dashboardActivation", projectId],
      ["dashboardAnalyticsReport", projectId],
      ...ANALYTICS_PROVIDER_ORDER.map((provider) =>
        ANALYTICS_PROVIDERS[provider].connectionQueryKey(projectId),
      ),
    ])
      void queryClient.invalidateQueries({ queryKey });
  };
  const activate = useMutation({
    mutationFn: (provider: AnalyticsProvider) =>
      setActiveAnalyticsProvider({ data: { projectId, provider } }),
    onSuccess: (_, provider) => {
      toast.success(`${ANALYTICS_PROVIDERS[provider].name} is now active`);
      refresh();
    },
  });
  const disconnect = useMutation({
    // Shown in the confirmation, which stays open on failure.
    meta: { errorToast: false },
    mutationFn: (provider: AnalyticsProvider) =>
      ANALYTICS_PROVIDERS[provider].disconnect(projectId),
    onSuccess: (_, provider) => {
      toast.success(`${ANALYTICS_PROVIDERS[provider].name} disconnected`);
      setDisconnecting(null);
      refresh();
    },
  });

  const sources = sourcesQuery.data;
  const unconnected = ANALYTICS_PROVIDER_ORDER.filter(
    (provider) => !sources?.connected.some((s) => s.provider === provider),
  );
  // With one provider left there is nothing to choose.
  const openConnect = () =>
    setDialog({
      provider: unconnected.length === 1 ? unconnected[0] : null,
      editing: false,
    });
  const connectButton = (
    <Btn size="sm" icon={<PlusIcon aria-hidden />} onClick={openConnect}>
      Connect provider
    </Btn>
  );

  return (
    <Section
      id="analytics"
      title="Analytics"
      flush
      className="o-ws-analytics"
      actions={
        sources?.canManage &&
        sources.connected.length > 0 &&
        unconnected.length > 0
          ? connectButton
          : null
      }
    >
      {sourcesQuery.isPending ? (
        <GhostRows rows={2} label="Loading analytics" />
      ) : sourcesQuery.isError ? (
        <LoadError
          error={sourcesQuery.error}
          fallback="Couldn't load this project's analytics."
          onRetry={() => void sourcesQuery.refetch()}
          retrying={sourcesQuery.isFetching}
        />
      ) : sourcesQuery.data.connected.length === 0 ? (
        <SectionMessage
          compact
          icon={ChartLineIcon}
          title="No analytics connected"
          actions={sourcesQuery.data.canManage ? connectButton : null}
        >
          See organic traffic and conversions on the dashboard and in your
          agents.
        </SectionMessage>
      ) : (
        <DataGrid
          label="Analytics providers"
          columns={providerColumns(sourcesQuery.data.active)}
          rows={sourcesQuery.data.connected}
          getRowId={(row) => row.provider}
          actionsWidth="48px"
          actionsVisible
          rowActions={(row) =>
            sourcesQuery.data.canManage ? (
              <ProviderMenu
                source={row}
                active={sourcesQuery.data.active === row.provider}
                activating={activate.isPending}
                onActivate={() => activate.mutate(row.provider)}
                onChange={() =>
                  setDialog({ provider: row.provider, editing: true })
                }
                onDisconnect={() => {
                  disconnect.reset();
                  setDisconnecting(row.provider);
                }}
              />
            ) : null
          }
        />
      )}
      {dialog ? (
        <ConnectDialog
          projectId={projectId}
          state={dialog}
          sources={sources}
          choices={unconnected}
          onChange={setDialog}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {disconnecting && sources ? (
        <ConfirmAction
          title={`Disconnect ${ANALYTICS_PROVIDERS[disconnecting].name}?`}
          confirmLabel="Disconnect"
          pending={disconnect.isPending}
          onClose={() => setDisconnecting(null)}
          onConfirm={() => disconnect.mutate(disconnecting)}
          extra={
            disconnect.error ? (
              <p role="alert" className="o-ws-hint o-ws-error">
                {getStandardErrorMessage(disconnect.error)}
              </p>
            ) : null
          }
        >
          {disconnectNotice(disconnecting, sources)}
        </ConfirmAction>
      ) : null}
    </Section>
  );
}

function providerColumns(
  active: AnalyticsProvider | null,
): GridColumn<ConnectedSource>[] {
  return [
    {
      id: "provider",
      header: "Provider",
      width: "minmax(200px, 1fr)",
      cell: ({ provider, name: connectedTo }) => {
        const { name, Logo } = ANALYTICS_PROVIDERS[provider];
        return (
          <span className="o-an-provider">
            <Logo className="o-an-provider-logo" aria-hidden />
            <span className="o-an-provider-text">
              <span className="o-an-provider-name">{name}</span>
              <span className="o-an-provider-detail">{connectedTo}</span>
            </span>
          </span>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      width: "104px",
      cell: ({ provider }) =>
        active === provider ? (
          <span className="o-ws-status" data-tone="ok">
            Active
          </span>
        ) : (
          <span className="o-ws-status">Connected</span>
        ),
    },
  ];
}

function ProviderMenu({
  source,
  active,
  activating,
  onActivate,
  onChange,
  onDisconnect,
}: {
  source: ConnectedSource;
  active: boolean;
  activating: boolean;
  onActivate: () => void;
  onChange: () => void;
  /** Opens the disconnect confirmation. */
  onDisconnect: () => void;
}) {
  const { name, changeLabel } = ANALYTICS_PROVIDERS[source.provider];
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
        {active ? null : (
          <DropdownMenuItem disabled={activating} onClick={onActivate}>
            <CheckCircleIcon />
            Make active
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={onChange}>
          <ArrowsLeftRightIcon />
          {changeLabel}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDisconnect}>
          <PlugsIcon />
          Disconnect
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ConnectDialog({
  projectId,
  state,
  sources,
  choices,
  onChange,
  onClose,
}: {
  projectId: string;
  state: DialogState;
  sources: Sources | undefined;
  /** The providers not yet connected. */
  choices: AnalyticsProvider[];
  onChange: (state: DialogState) => void;
  onClose: () => void;
}) {
  const { provider, editing } = state;
  const config = provider ? ANALYTICS_PROVIDERS[provider] : null;
  const connectedTo = sources?.connected.find(
    (s) => s.provider === provider,
  )?.name;
  // Setup reached from the choice goes back to it; otherwise it closes.
  const backToChoice = !editing && choices.length > 1;
  let body: ReactNode;
  if (provider) {
    body = (
      <AnalyticsProviderCard
        key={`${provider}:${editing}`}
        bare
        provider={provider}
        projectId={projectId}
        editing={editing}
        onBack={() =>
          backToChoice
            ? onChange({ provider: null, editing: false })
            : onClose()
        }
        backLabel={backToChoice ? "Back" : "Cancel"}
        onDone={onClose}
      />
    );
  } else {
    body = (
      <div className="o-an-choices">
        {choices.map((choice) => {
          const { name, Logo } = ANALYTICS_PROVIDERS[choice];
          return (
            <button
              key={choice}
              type="button"
              className="o-an-choice"
              onClick={() => onChange({ provider: choice, editing: false })}
            >
              <Logo className="o-an-provider-logo" aria-hidden />
              <span>{name}</span>
              <CaretRightIcon className="o-an-choice-caret" aria-hidden />
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <GlassDialog
      title={
        !config
          ? "Connect analytics"
          : editing
            ? `${config.name}: ${config.changeLabel.toLowerCase()}`
            : `Connect ${config.name}`
      }
      description={editing ? `Now reading ${connectedTo}.` : undefined}
      closeButton={!provider}
      onClose={onClose}
    >
      {body}
    </GlassDialog>
  );
}

function disconnectNotice(provider: AnalyticsProvider, sources: Sources) {
  const next = sources.connected.find((s) => s.provider !== provider);
  const stops = `OpenSEO stops reading ${ANALYTICS_PROVIDERS[provider].name} for this project.`;
  if (sources.active !== provider) return stops;
  return next
    ? `${stops} ${ANALYTICS_PROVIDERS[next.provider].name} becomes the active provider.`
    : `${stops} The dashboard and your agents will have no analytics until you connect a provider.`;
}
