import { useEffect, useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowsLeftRightIcon, PlugsIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction } from "@/client/components/optic";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/client/components/ui/dropdown-menu";
import {
  IntegrationMenu,
  IntegrationRow,
} from "@/client/features/integrations/IntegrationRow";
import { WEBSITE_LOGOS } from "@/client/features/integrations/WebsiteLogos";
import { WebsiteSiteDialog } from "@/client/features/integrations/WebsiteSiteDialog";
import { Section } from "@/client/features/settings/optic/layout";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  disconnectWebsite,
  getWebsiteConnections,
  signInToWebsite,
} from "@/serverFunctions/websites";
import {
  WEBSITE_PROVIDER_NAMES,
  WebsiteConnectError,
  WebsiteConnectionStatus,
  WebsiteProvider,
} from "@/shared/websites";

export const websiteConnectionsOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["websiteConnections", projectId],
    queryFn: () => getWebsiteConnections({ data: { projectId } }),
  });

/** What the provider's consent page sent the member back with. */
export type WebsiteReturn = {
  provider: WebsiteProvider;
  error?: WebsiteConnectError;
};

/**
 * The member's own sign-ins to website builders, which let their agent
 * read the project's site and suggest changes to it. Renders nothing while the feature is off.
 */
export function WebsiteSettings({
  projectId,
  returned: initialReturn,
  onReturnSeen,
}: {
  projectId: string;
  returned?: WebsiteReturn;
  /** Clears it from the address, so a reload doesn't show it again. */
  onReturnSeen: () => void;
}) {
  const queryClient = useQueryClient();
  const query = useQuery(websiteConnectionsOptions(projectId));
  const [returned] = useState(initialReturn);
  useEffect(() => {
    if (initialReturn) onReturnSeen();
  }, [initialReturn, onReturnSeen]);
  const [choosing, setChoosing] = useState(
    returned && !returned.error ? returned.provider : null,
  );
  const [disconnecting, setDisconnecting] = useState<WebsiteProvider | null>(
    null,
  );
  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ["websiteConnections", projectId],
    });
  const signIn = useMutation({
    mutationFn: (provider: WebsiteProvider) =>
      signInToWebsite({ data: { projectId, provider } }),
    onSuccess: (url) => window.location.assign(url),
  });
  const disconnect = useMutation({
    // Shown in the confirmation, which stays open on failure.
    meta: { errorToast: false },
    mutationFn: (provider: WebsiteProvider) =>
      disconnectWebsite({ data: { projectId, provider } }),
    onSuccess: (_, provider) => {
      toast.success(`${WEBSITE_PROVIDER_NAMES[provider]} disconnected`);
      setDisconnecting(null);
      void refresh();
    },
  });

  const connections = query.data;
  // Off for this member, or not known to be on.
  if (!connections) return null;
  return (
    <Section
      id="website-management"
      title={
        <>
          Website management <span className="o-badge">Beta</span>
        </>
      }
      description="Let your agent read your site and suggest changes for you to apply."
      flush
    >
      {Object.values(WebsiteProvider).map((provider) => {
        const name = WEBSITE_PROVIDER_NAMES[provider];
        const Logo = WEBSITE_LOGOS[provider];
        const connection = connections.find((c) => c.provider === provider);
        const failed =
          returned?.provider === provider ? returned.error : undefined;
        const signingIn = signIn.isPending && signIn.variables === provider;
        const expired =
          connection?.status === WebsiteConnectionStatus.NeedsSignIn;
        return (
          <IntegrationRow
            key={provider}
            logo={<Logo />}
            name={name}
            detail={
              failed
                ? CONNECT_ERRORS[failed]
                : expired
                  ? "Your sign-in expired."
                  : (connection?.siteUrl?.replace(/^https?:\/\//, "") ??
                    connection?.siteName)
            }
            problem={Boolean(failed) || expired}
          >
            {!connection || expired ? (
              <Btn
                size="sm"
                aria-label={
                  expired ? `Sign in to ${name} again` : `Connect ${name}`
                }
                pending={signingIn}
                onClick={() => signIn.mutate(provider)}
              >
                {expired ? "Sign in again" : "Connect"}
              </Btn>
            ) : connection.status === WebsiteConnectionStatus.NeedsSite ? (
              <Btn
                size="sm"
                aria-label={`Choose a ${name} site`}
                onClick={() => setChoosing(provider)}
              >
                Choose site
              </Btn>
            ) : (
              <span className="o-ws-status" data-tone="ok">
                Connected
              </span>
            )}
            {connection ? (
              <IntegrationMenu name={name}>
                {connection.status === WebsiteConnectionStatus.Connected ? (
                  <>
                    <DropdownMenuItem onClick={() => setChoosing(provider)}>
                      <ArrowsLeftRightIcon />
                      Change site
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                ) : null}
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    disconnect.reset();
                    setDisconnecting(provider);
                  }}
                >
                  <PlugsIcon />
                  Disconnect
                </DropdownMenuItem>
              </IntegrationMenu>
            ) : null}
          </IntegrationRow>
        );
      })}
      {choosing ? (
        <WebsiteSiteDialog
          projectId={projectId}
          provider={choosing}
          currentSiteId={
            connections.find((c) => c.provider === choosing)?.siteId ?? null
          }
          onSignIn={() => signIn.mutate(choosing)}
          signingIn={signIn.isPending}
          onClose={() => {
            setChoosing(null);
            void refresh();
          }}
        />
      ) : null}
      {disconnecting ? (
        <ConfirmAction
          title={`Disconnect ${WEBSITE_PROVIDER_NAMES[disconnecting]}?`}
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
          Your agent stops reading this site and suggesting changes to it.
        </ConfirmAction>
      ) : null}
    </Section>
  );
}

const CONNECT_ERRORS: Record<WebsiteConnectError, string> = {
  [WebsiteConnectError.Denied]: "Access wasn’t approved.",
  [WebsiteConnectError.Failed]: "The sign-in didn’t finish.",
};
