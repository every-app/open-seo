import { useQuery } from "@tanstack/react-query";
import {
  CaretRightIcon,
  FileTextIcon,
  ClockCounterClockwiseIcon,
  KeyIcon,
  MagnifyingGlassIcon,
  SparkleIcon,
  TrendUpIcon,
  XIcon,
} from "@phosphor-icons/react";
import { cn } from "cn";
import { CountryFlag } from "@/client/components/CountryFlag";
import type { DomainSearchHistoryItem } from "@/client/hooks/useDomainSearchHistory";
import { projectContextQueryKey } from "@/client/features/projects/project-context/shared";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { getProjectContext } from "@/serverFunctions/projectContext";
import { LOCATION_OPTIONS } from "@/shared/keyword-locations";
import { RESEARCH_SCOPE_LABELS } from "@/shared/researchScope";
import { Favicon } from "@/client/components/optic";

const MAX_COMPETITORS = 3;

const WHAT_YOU_GET = [
  {
    icon: TrendUpIcon,
    title: "Organic traffic",
    note: "Estimated visits a month from Google, and how many keywords rank",
  },
  {
    icon: KeyIcon,
    title: "Top keywords",
    note: "Each keyword's rank, traffic, volume and ranking page",
  },
  {
    icon: FileTextIcon,
    title: "Top pages",
    note: "The pages that bring the most traffic, and their keywords",
  },
];

const relative = new Intl.RelativeTimeFormat("en", {
  numeric: "auto",
  style: "short",
});
function ago(timestamp: number) {
  const minutes = Math.round((timestamp - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

/** The project's site and its saved competitors, as one-click lookups. */
function useSuggestedSites(projectId: string) {
  const projectsQuery = useQuery(projectsQueryOptions());
  const contextQuery = useQuery({
    queryKey: projectContextQueryKey(projectId),
    queryFn: () => getProjectContext({ data: { projectId } }),
  });
  const ownDomain = projectsQuery.data?.find(
    (project) => project.id === projectId,
  )?.domain;
  return [
    ...(ownDomain ? [{ domain: ownDomain, note: "Your website" }] : []),
    ...(contextQuery.data?.competitors ?? [])
      .slice(0, MAX_COMPETITORS)
      .map((competitor) => ({ domain: competitor.domain, note: "Competitor" })),
  ];
}

/** Before a lookup: past lookups, and the sites worth looking up next. */
export function StartPanels({
  projectId,
  history,
  historyLoaded,
  onSelectHistory,
  onRemoveHistory,
  onLookUp,
}: {
  projectId: string;
  history: DomainSearchHistoryItem[];
  historyLoaded: boolean;
  onSelectHistory: (item: DomainSearchHistoryItem) => void;
  onRemoveHistory: (timestamp: number) => void;
  onLookUp: (domain: string) => void;
}) {
  const looked = new Set(history.map((item) => item.domain));
  const sites = useSuggestedSites(projectId).filter(
    (site) => !looked.has(site.domain),
  );
  const hasHistory = history.length > 0;
  // Until history loads, hold the layout rather than flash the first-visit copy.
  if (!historyLoaded) return null;

  return (
    <div className={cn("o-start", sites.length === 0 && "o-one")}>
      <section
        className="o-panel o-thick o-cast"
        aria-labelledby="dom-recent-title"
      >
        <div className="o-sub-head">
          <h2 className="o-sub-title o-dom-sub-title" id="dom-recent-title">
            {hasHistory ? (
              <ClockCounterClockwiseIcon aria-hidden />
            ) : (
              <MagnifyingGlassIcon aria-hidden />
            )}
            {hasHistory ? "Recent searches" : "What a lookup shows"}
          </h2>
        </div>
        {hasHistory ? (
          <ul className="o-tiles">
            {history.slice(0, 8).map((item) => (
              <li key={item.timestamp}>
                <button
                  type="button"
                  className="o-tile o-has-remove"
                  onClick={() => onSelectHistory(item)}
                >
                  <Favicon domain={item.domain} />
                  <span className="o-tile-main">
                    <b>{item.domain}</b>
                    <small>
                      {RESEARCH_SCOPE_LABELS[item.scope]}
                      {item.locationCode != null ? (
                        <>
                          <span aria-hidden>·</span>
                          <CountryFlag locationCode={item.locationCode} />
                          {LOCATION_OPTIONS.find(
                            (option) => option.code === item.locationCode,
                          )?.label ?? item.locationCode}
                        </>
                      ) : null}
                    </small>
                  </span>
                  <span className="o-note o-tnum">{ago(item.timestamp)}</span>
                </button>
                <button
                  type="button"
                  className="o-btn o-btn-quiet o-sm o-icon-btn o-remove"
                  aria-label={`Remove ${item.domain} from recent searches`}
                  onClick={() => onRemoveHistory(item.timestamp)}
                >
                  <XIcon aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="o-tiles">
            {WHAT_YOU_GET.map((item) => (
              <li key={item.title} className="o-tile o-dom-static">
                <item.icon aria-hidden />
                <span className="o-tile-main">
                  <b>{item.title}</b>
                  <small>{item.note}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sites.length > 0 ? (
        <section
          className="o-panel o-thick o-cast"
          aria-labelledby="dom-suggested-title"
        >
          <div className="o-sub-head">
            <h2
              className="o-sub-title o-dom-sub-title"
              id="dom-suggested-title"
            >
              <SparkleIcon aria-hidden />
              Your site and competitors
            </h2>
          </div>
          <ul className="o-tiles">
            {sites.map((site) => (
              <li key={site.domain}>
                <button
                  type="button"
                  className="o-tile"
                  onClick={() => onLookUp(site.domain)}
                >
                  <Favicon domain={site.domain} />
                  <span className="o-tile-main">
                    <b>{site.domain}</b>
                  </span>
                  <span className="o-note">{site.note}</span>
                  <CaretRightIcon className="o-chev" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
