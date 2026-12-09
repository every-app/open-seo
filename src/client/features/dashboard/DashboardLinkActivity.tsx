import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { WarningIcon, LinkIcon } from "@phosphor-icons/react";
import { fmtInt } from "@/client/components/optic";
import { getErrorCode } from "@/client/lib/error-messages";
import { GetCreditsButton } from "@/client/features/billing/InsufficientCreditsError";
import { getDashboardLinkActivity } from "@/serverFunctions/dashboard";
import {
  DashPanel,
  ExternalPage,
  Freshness,
  Ghost,
  InfoTip,
  PanelError,
  PanelLink,
} from "./parts";

/**
 * Sites that started linking to the project's website this week, newest
 * sites first; individual new links when no new site turned up.
 */
export function DashboardLinkActivity({
  projectId,
  domain,
}: {
  projectId: string;
  domain: string;
}) {
  const query = useQuery({
    queryKey: ["dashboardLinkActivity", projectId, domain],
    queryFn: () => getDashboardLinkActivity({ data: { projectId } }),
    staleTime: 86400_000,
    retry: false,
  });
  const data = query.data;
  const outOfCredits = getErrorCode(query.error) === "INSUFFICIENT_CREDITS";
  // The backlink index rejected the request: most often a website it doesn't
  // cover, but the same code also comes back for a request it couldn't read,
  // so the message still offers a retry.
  const unknownSite = getErrorCode(query.error) === "VALIDATION_ERROR";

  return (
    <DashPanel
      id="links"
      title="New backlinks"
      icon={<LinkIcon className="o-dash-src-ic" aria-hidden />}
      meta={
        <>
          Found in the past week
          <InfoTip label="About new links">
            <p>We show new linking sites first.</p>
            <p>A link may be older than the date it was found.</p>
          </InfoTip>
        </>
      }
      action={
        <PanelLink
          to="/p/$projectId"
          params={{ projectId }}
          search={{ tab: "backlinks" }}
          aria-label="View all new backlinks"
        >
          All backlinks
        </PanelLink>
      }
    >
      {query.isError ? (
        outOfCredits ? (
          <div className="o-msg o-compact o-dash-fill" role="alert">
            <span className="o-ic o-warn">
              <WarningIcon aria-hidden />
            </span>
            <h3>You're out of credits</h3>
            <p>New backlinks are checked once a day, using a few credits.</p>
            <div className="o-actions">
              <GetCreditsButton />
            </div>
          </div>
        ) : unknownSite ? (
          <div className="o-msg o-compact o-dash-fill">
            <span className="o-ic">
              <LinkIcon aria-hidden />
            </span>
            <h3>No backlink data for {domain}</h3>
            <p>
              The backlink index only covers public websites. Check the address
              in project settings.
            </p>
            <div className="o-actions">
              <button
                type="button"
                className="o-btn o-btn-secondary o-sm"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                Try again
              </button>
              <Link
                to="/p/$projectId/settings"
                params={{ projectId }}
                className="o-btn o-btn-quiet o-sm"
              >
                Project settings
              </Link>
            </div>
          </div>
        ) : (
          <PanelError
            title="Couldn't load new links"
            error={query.error}
            icon={WarningIcon}
            retrying={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        )
      ) : !data ? (
        <div className="o-dash-body" aria-hidden>
          <ul className="o-dash-list">
            {[58, 44, 66, 50, 38].map((width, index) => (
              <li key={index}>
                <Ghost width={`${width}%`} />
                <Ghost width={28} className="o-dash-n" />
              </li>
            ))}
          </ul>
        </div>
      ) : data.value.length ? (
        <div className="o-dash-body">
          <div className="o-dash-list-head" aria-hidden>
            <span>Referring domain</span>
            <span>Backlinks</span>
          </div>
          <ul className="o-dash-list">
            {data.value.slice(0, 5).map((row, index) => (
              <li key={row.domain ?? index}>
                <span className="o-dash-kw">
                  <ExternalPage
                    url={row.domain ? `https://${row.domain}` : null}
                    label={row.domain}
                  />
                </span>
                <span className="o-tnum o-dash-n">
                  {row.backlinks == null ? "–" : fmtInt(row.backlinks)}
                </span>
              </li>
            ))}
          </ul>
          <Freshness {...data} />
        </div>
      ) : data.links.length ? (
        <div className="o-dash-body">
          <div className="o-dash-list-head" aria-hidden>
            <span>Referring page</span>
            <span>Anchor</span>
          </div>
          <ul className="o-dash-list o-dash-pairs">
            {data.links.slice(0, 5).map((row, index) => (
              <li key={`${row.urlFrom}:${index}`}>
                <span className="o-dash-kw">
                  <ExternalPage url={row.urlFrom} label={row.domainFrom} />
                </span>
                <span className="o-dash-anchor" title={row.anchor ?? undefined}>
                  {row.anchor || "–"}
                </span>
              </li>
            ))}
          </ul>
          <Freshness {...data} />
        </div>
      ) : (
        <div className="o-msg o-compact o-dash-fill">
          <span className="o-ic">
            <LinkIcon aria-hidden />
          </span>
          <h3>No new links this week</h3>
          <p>Explore the sites already linking to you.</p>
          <div className="o-actions">
            <Link
              to="/p/$projectId"
              params={{ projectId }}
              search={{ tab: "backlinks" }}
              className="o-btn o-btn-secondary o-sm"
            >
              View backlinks
            </Link>
          </div>
          <Freshness {...data} />
        </div>
      )}
    </DashPanel>
  );
}
