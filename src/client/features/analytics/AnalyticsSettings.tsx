import { useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowsLeftRightIcon,
  CaretRightIcon,
  CheckCircleIcon,
  PlugsIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, GlassDialog } from "@/client/components/optic";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/client/components/ui/collapsible";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/client/components/ui/dropdown-menu";
import { AnalyticsProviderCard } from "@/client/features/analytics/AnalyticsProviderCard";
import { ANALYTICS_PROVIDERS } from "@/client/features/analytics/analyticsProviders";
import { getGoogleLinkError } from "@/client/features/integrations/googleLinkError";
import {
  IntegrationMenu,
  IntegrationRow,
} from "@/client/features/integrations/IntegrationRow";
import { useGoogleConnect } from "@/client/features/integrations/useGoogleConnect";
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

/** A provider's setup, or a change to its saved connection. */
type DialogState = { provider: AnalyticsProvider; editing: boolean };

export const analyticsSourcesOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["analyticsSources", projectId],
    queryFn: () => getProjectAnalyticsSources({ data: { projectId } }),
  });

/**
 * The project's connected analytics providers, what they read, and which one is
 * active: the one the dashboard and agents read. The rest stay folded away once
 * one is connected.
 */
export function AnalyticsSettings({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const sourcesQuery = useQuery(analyticsSourcesOptions(projectId));
  // Back from Google's consent screen: reopen GA4's setup so its property
  // picker resumes, or says what went wrong.
  const [dialog, setDialog] = useState<DialogState | null>(() =>
    googlePickerPending("ga4", projectId) || getGoogleLinkError("ga4")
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
  const openSetup = (provider: AnalyticsProvider) =>
    setDialog({ provider, editing: false });
  const googleAnalytics = useGoogleConnect("ga4", projectId, () =>
    openSetup(AnalyticsProvider.GoogleAnalytics),
  );

  const others = ANALYTICS_PROVIDER_ORDER.filter(
    (provider) => !sources?.connected.some((s) => s.provider === provider),
  );
  const otherRows = others.map((provider) => {
    const { name, Logo } = ANALYTICS_PROVIDERS[provider];
    const isGoogle = provider === AnalyticsProvider.GoogleAnalytics;
    return (
      <IntegrationRow key={provider} logo={<Logo aria-hidden />} name={name}>
        {sources?.canManage ? (
          <Btn
            size="sm"
            aria-label={`Connect ${name}`}
            pending={isGoogle && googleAnalytics.connecting}
            onClick={() =>
              isGoogle ? googleAnalytics.connect() : openSetup(provider)
            }
          >
            Connect
          </Btn>
        ) : (
          <span className="o-ws-status">Not connected</span>
        )}
      </IntegrationRow>
    );
  });

  return (
    <Section
      id="analytics"
      title="Analytics"
      description="Organic traffic and conversions for your dashboard and agents."
      flush
    >
      {sourcesQuery.isPending ? (
        // As tall as one connected provider and the toggle under it.
        <GhostRows rows={2} label="Loading analytics" />
      ) : !sources ? (
        <LoadError
          error={sourcesQuery.error}
          fallback="Couldn't load this project's analytics."
          onRetry={() => void sourcesQuery.refetch()}
          retrying={sourcesQuery.isFetching}
        />
      ) : (
        <>
          {sources.connected.map((source) => {
            const { provider } = source;
            const { name, Logo } = ANALYTICS_PROVIDERS[provider];
            const active = sources.active === provider;
            return (
              <IntegrationRow
                key={provider}
                logo={<Logo aria-hidden />}
                name={name}
                detail={source.name}
              >
                <span
                  className="o-ws-status"
                  data-tone={active ? "ok" : undefined}
                >
                  {active ? "Active" : "Connected"}
                </span>
                {sources.canManage ? (
                  <ProviderMenu
                    source={source}
                    active={active}
                    activating={activate.isPending}
                    onActivate={() => activate.mutate(provider)}
                    onChange={() => setDialog({ provider, editing: true })}
                    onDisconnect={() => {
                      disconnect.reset();
                      setDisconnecting(provider);
                    }}
                  />
                ) : null}
              </IntegrationRow>
            );
          })}
          {sources.connected.length === 0 ? (
            otherRows
          ) : others.length > 0 ? (
            <Collapsible>
              <CollapsibleTrigger className="o-ws-int-more">
                <CaretRightIcon aria-hidden />
                See all providers
              </CollapsibleTrigger>
              <CollapsibleContent>{otherRows}</CollapsibleContent>
            </Collapsible>
          ) : null}
        </>
      )}
      {dialog ? (
        <ConnectDialog
          projectId={projectId}
          state={dialog}
          sources={sources}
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
    <IntegrationMenu name={name}>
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
    </IntegrationMenu>
  );
}

function ConnectDialog({
  projectId,
  state: { provider, editing },
  sources,
  onClose,
}: {
  projectId: string;
  state: DialogState;
  sources: Sources | undefined;
  onClose: () => void;
}) {
  const { name, changeLabel } = ANALYTICS_PROVIDERS[provider];
  const connectedTo = sources?.connected.find(
    (s) => s.provider === provider,
  )?.name;
  return (
    <GlassDialog
      title={
        editing ? `${name}: ${changeLabel.toLowerCase()}` : `Connect ${name}`
      }
      description={editing ? `Now reading ${connectedTo}.` : undefined}
      onClose={onClose}
    >
      <AnalyticsProviderCard
        bare
        provider={provider}
        projectId={projectId}
        editing={editing}
        onBack={onClose}
        backLabel="Cancel"
        onDone={onClose}
      />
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
