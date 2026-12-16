import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CaretRightIcon } from "@phosphor-icons/react";
import { fmtCompact, fmtInt, Seg } from "@/client/components/optic";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { getSearchPerformanceOpportunities } from "@/serverFunctions/searchPerformance";
import {
  getDashboardEmergingQueries,
  getDashboardKeywords,
} from "@/serverFunctions/dashboard";
import { ExternalPage, Freshness, PanelError, pathOf } from "./parts";
import { SiteTable, type TableColumn, type TableFilter } from "./SiteTable";

const SOURCES = [
  { value: "new", label: "New this week" },
  { value: "top", label: "Top keywords" },
  { value: "striking", label: "Striking distance" },
] as const;
type Source = (typeof SOURCES)[number]["value"];

const DESCRIPTIONS: Record<Source, string> = {
  new: "Searches where your website appeared in the latest week of Search Console data, but not in the previous four weeks.",
  top: "Searches bringing the most clicks to your website over the last 28 days.",
  striking:
    "Keywords at positions 5–20 over the last 28 days. Improving the listed page could help them move higher.",
};

type Keyword = {
  query: string;
  page?: string;
  clicks: number;
  impressions: number;
  position: number;
};

const COUNT_STOPS = [0, 10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000];
const CLICK_STOPS = [0, 1, 5, 10, 50, 100, 500, 1000, 5000];
const POSITION_STOPS = [1, 3, 5, 10, 20, 30, 50, 100];

/** Search Console keywords: new this week, the top earners, and the near misses. */
export function DashboardKeywords({
  projectId,
  connected,
  siteUrl,
}: {
  projectId: string;
  connected: boolean;
  siteUrl: string | null;
}) {
  const [source, setSource] = useState<Source>("new");
  const emerging = useQuery({
    queryKey: ["dashboardEmergingQueries", projectId, siteUrl],
    queryFn: () => getDashboardEmergingQueries({ data: { projectId } }),
    enabled: connected && source === "new",
    staleTime: 10 * 60_000,
    retry: false,
  });
  const keywords = useQuery({
    queryKey: ["dashboardGscKeywords", projectId, siteUrl],
    queryFn: () => getDashboardKeywords({ data: { projectId } }),
    enabled: connected && source === "top",
    staleTime: 10 * 60_000,
    retry: false,
  });
  const striking = useQuery({
    queryKey: ["dashboardGscOpportunities", projectId, siteUrl, "last_28_days"],
    queryFn: () =>
      getSearchPerformanceOpportunities({
        data: { projectId, dateRange: "last_28_days" },
      }),
    enabled: connected && source === "striking",
    staleTime: 10 * 60_000,
  });
  if (!connected)
    return (
      <div className="o-dash-connect">
        <GoogleConnectionCard provider="gsc" projectId={projectId} prominent />
      </div>
    );

  const query =
    source === "new" ? emerging : source === "top" ? keywords : striking;
  const cached =
    source === "new" ? emerging.data : source === "top" ? keywords.data : null;
  const result =
    source === "striking"
      ? striking.data && {
          connected: striking.data.connected,
          rows: striking.data.connected ? striking.data.rows : [],
        }
      : cached?.value;
  if (result && !result.connected)
    return (
      <div className="o-dash-connect">
        <GoogleConnectionCard provider="gsc" projectId={projectId} prominent />
      </div>
    );

  const rows: Keyword[] = result?.rows ?? [];
  const showPages = source === "striking";
  // On a phone each list keeps the number it is about and drops the others.
  const key =
    source === "new" ? "impressions" : source === "top" ? "clicks" : "position";
  const narrow = (id: string) => (id === key ? undefined : 560);
  const columns: TableColumn<Keyword>[] = [
    {
      id: "query",
      header: "Keyword",
      width: showPages ? "minmax(180px, 1fr)" : "minmax(160px, 1fr)",
      cell: (row) => (
        <span className="o-kw" title={row.query}>
          <span>{row.query}</span>
        </span>
      ),
      sortValue: (row) => row.query.toLowerCase(),
    },
    ...(showPages
      ? [
          {
            id: "page",
            header: "Page",
            width: "minmax(180px, 1fr)",
            hideBelow: 720,
            cell: (row: Keyword) => (
              <ExternalPage url={row.page ?? null} label={pathOf(row.page)} />
            ),
            sortValue: (row: Keyword) => row.page ?? "",
          },
        ]
      : []),
    {
      id: "impressions",
      header: "Impressions",
      width: "120px",
      align: "end",
      hideBelow: narrow("impressions"),
      cell: (row) => fmtInt(row.impressions),
      sortValue: (row) => row.impressions,
    },
    {
      id: "clicks",
      header: "Clicks",
      width: "96px",
      align: "end",
      hideBelow: narrow("clicks"),
      cell: (row) => fmtInt(row.clicks),
      sortValue: (row) => row.clicks,
    },
    {
      id: "position",
      header: "Avg. position",
      width: "120px",
      align: "end",
      hideBelow: narrow("position"),
      cell: (row) => row.position.toFixed(1),
      sortValue: (row) => row.position,
    },
  ];
  const filters: TableFilter<Keyword>[] = [
    {
      id: "query",
      label: "Keyword",
      kind: "text",
      get: (row) => row.query,
      placeholder: "pricing, near me",
    },
    ...(showPages
      ? [
          {
            id: "page",
            label: "Page",
            kind: "text" as const,
            get: (row: Keyword) => row.page ?? "",
            placeholder: "/blog/",
          },
        ]
      : []),
    {
      id: "impressions",
      label: "Impressions",
      kind: "range",
      get: (row) => row.impressions,
      stops: COUNT_STOPS,
      openEnded: true,
      format: (n) => fmtCompact(n),
      presets: [
        { label: "100+", min: "100", max: "" },
        { label: "1K+", min: "1000", max: "" },
      ],
    },
    {
      id: "clicks",
      label: "Clicks",
      kind: "range",
      get: (row) => row.clicks,
      stops: CLICK_STOPS,
      openEnded: true,
      format: (n) => fmtCompact(n),
      presets: [
        { label: "None", min: "", max: "0" },
        { label: "1+", min: "1", max: "" },
        { label: "10+", min: "10", max: "" },
      ],
    },
    {
      id: "position",
      label: "Average position",
      kind: "range",
      get: (row) => row.position,
      stops: POSITION_STOPS,
      openEnded: true,
      step: "0.1",
      format: (n) => String(n),
      presets: [
        { label: "Top 3", min: "", max: "3" },
        { label: "Top 10", min: "", max: "10" },
        { label: "11–20", min: "11", max: "20" },
      ],
    },
  ];

  return (
    <SiteTable
      label="Search Console keywords"
      noun={{ one: "keyword", many: "keywords" }}
      resetKey={source}
      views={
        <Seg
          size="sm"
          label="Keyword list"
          value={source}
          onChange={setSource}
          options={[...SOURCES]}
        />
      }
      description={
        <>
          {DESCRIPTIONS[source]}
          {cached ? <Freshness {...cached} /> : null}
        </>
      }
      actions={
        <Link
          to="/p/$projectId/search-performance"
          params={{ projectId }}
          className="o-btn o-btn-quiet o-sm o-dash-link"
        >
          GSC insights
          <CaretRightIcon aria-hidden />
        </Link>
      }
      rows={rows}
      columns={columns}
      getRowId={(row) => `${row.query}\u0000${row.page ?? ""}`}
      filters={filters}
      initialSort={{
        field: source === "top" ? "clicks" : "impressions",
        dir: "desc",
      }}
      isLoading={query.isPending}
      error={
        query.isError ? (
          <PanelError
            title="Couldn't load keywords"
            error={query.error}
            retrying={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : null
      }
      empty={
        source === "new"
          ? emerging.data?.value.hasSearchData === false
            ? {
                title: "No search data yet",
                description:
                  "Google hasn't reported searches for your website yet.",
              }
            : {
                title: "No new keywords this week",
                description: "See your existing searches under Top keywords.",
              }
          : source === "striking"
            ? { title: "No keywords at positions 5–20 in this period" }
            : { title: "No keywords yet" }
      }
    />
  );
}
