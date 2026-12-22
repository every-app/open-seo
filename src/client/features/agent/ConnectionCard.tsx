import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckIcon, BrowserIcon, ChartLineIcon } from "@phosphor-icons/react";
import { btnClass } from "@/client/components/optic";
import { analyticsSourcesOptions } from "@/client/features/analytics/AnalyticsSettings";
import { GoogleSearchConsoleLogo } from "@/client/features/integrations/GoogleProductLogos";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { websiteConnectionsOptions } from "@/client/features/integrations/WebsiteSettings";
import { WebsiteConnectionStatus } from "@/shared/websites";
import { ProjectConnection } from "@/types/schemas/agent";

const CARDS = {
  [ProjectConnection.SearchConsole]: {
    Logo: GoogleSearchConsoleLogo,
    title: "Connect Google Search Console",
    detail: "Your agent sees your real clicks, impressions and rankings.",
    hash: "search-console",
  },
  [ProjectConnection.Analytics]: {
    Logo: ChartLineIcon,
    title: "Connect your analytics",
    detail: "Your agent sees which pages bring traffic and conversions.",
    hash: "analytics",
  },
  [ProjectConnection.Website]: {
    Logo: BrowserIcon,
    title: "Connect your website",
    detail: "Your agent reads your site and suggests changes for you to apply.",
    hash: "website-management",
  },
};

/** Whether the source is connected by now, once that's known. */
function useConnected(connection: ProjectConnection, projectId: string) {
  const searchConsole = useQuery({
    ...googleConnectionOptions("gsc", projectId),
    enabled: connection === ProjectConnection.SearchConsole,
    select: ({ connected }) => connected,
  });
  const analytics = useQuery({
    ...analyticsSourcesOptions(projectId),
    enabled: connection === ProjectConnection.Analytics,
    select: ({ active }) => Boolean(active),
  });
  const website = useQuery({
    ...websiteConnectionsOptions(projectId),
    enabled: connection === ProjectConnection.Website,
    select: (connections) =>
      Boolean(
        connections?.some(
          ({ status }) => status === WebsiteConnectionStatus.Connected,
        ),
      ),
  });
  return {
    [ProjectConnection.SearchConsole]: searchConsole,
    [ProjectConnection.Analytics]: analytics,
    [ProjectConnection.Website]: website,
  }[connection];
}

/** The agent's suggestion to connect a source the request could use. */
export default function ConnectionCard({
  projectId,
  connection,
}: {
  projectId: string;
  connection: ProjectConnection;
}) {
  const { Logo, title, detail, hash } = CARDS[connection];
  const { data: connected, isPending } = useConnected(connection, projectId);
  return (
    <section className="agent-connection" aria-label={title}>
      <Logo aria-hidden />
      <div>
        <h3>{title}</h3>
        <p>{detail}</p>
      </div>
      {connected ? (
        <span className="agent-connection-done">
          <CheckIcon aria-hidden /> Connected
        </span>
      ) : (
        !isPending && (
          <Link
            to="/p/$projectId/settings/integrations"
            params={{ projectId }}
            hash={hash}
            className={btnClass()}
            aria-label={title}
          >
            Connect
          </Link>
        )
      )}
    </section>
  );
}
