import { useQuery } from "@tanstack/react-query";
import { DataGrid, type GridColumn } from "@/client/components/optic";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import { DailyChart } from "@/client/features/analytics/AnalyticsCharts";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import {
  BarList,
  LiveRead,
  Section,
} from "@/client/features/analytics/AnalyticsParts";
import {
  aiReferralsOptions,
  formatDuration,
  formatPercent,
  overviewOptions,
  searchEnginesOptions,
} from "@/client/features/analytics/analyticsQueries";
import { OrganicLandingsTable } from "@/client/features/analytics/OrganicLandingsTable";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import type {
  getUmamiAiReferrals,
  getUmamiSearchEngines,
} from "@/serverFunctions/umamiAnalytics";

const ENGINE_LABELS: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  yahoo: "Yahoo",
  duckduckgo: "DuckDuckGo",
  ecosia: "Ecosia",
  yandex: "Yandex",
  other: "Others (Baidu, Brave, MSN)",
};

const ASSISTANT_LABELS: Record<string, string> = {
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  copilot: "Copilot",
  gemini: "Gemini",
  claude: "Claude",
  deepseek: "DeepSeek",
  grok: "Grok",
  meta_ai: "Meta AI",
  mistral: "Mistral",
  other: "Other assistants",
};

type EngineRow = Extract<
  Awaited<ReturnType<typeof getUmamiSearchEngines>>,
  { connected: true }
>["engines"][number];

const ENGINE_COLUMNS: GridColumn<EngineRow>[] = [
  {
    id: "engine",
    header: "Search engine",
    width: "minmax(200px, 1fr)",
    cell: (row) => (
      <>
        <span className="font-medium">
          {ENGINE_LABELS[row.engine] ?? row.engine}
        </span>
        {row.domains.length > 0 ? (
          <span
            className="ml-2 text-xs text-(--o-ink-3)"
            title={row.domains.join(", ")}
          >
            {row.domains.slice(0, 3).join(", ")}
            {row.domains.length > 3 ? ", …" : ""}
          </span>
        ) : null}
      </>
    ),
  },
  {
    id: "visits",
    header: "Visits",
    width: "96px",
    align: "end",
    cell: (row) => formatCount(row.visits),
  },
  {
    id: "before",
    header: "Before",
    width: "96px",
    align: "end",
    hideBelow: 560,
    cell: (row) => (
      <span className="text-(--o-ink-3)">
        {formatCount(row.previousVisits)}
      </span>
    ),
  },
  {
    id: "visitors",
    header: "Visitors",
    width: "96px",
    align: "end",
    cell: (row) => formatCount(row.visitors),
  },
  {
    id: "bounce",
    header: "Bounce",
    width: "96px",
    align: "end",
    hideBelow: 640,
    cell: (row) => formatPercent(row.bounceRate),
  },
  {
    id: "avg",
    header: "Avg. visit",
    width: "96px",
    align: "end",
    hideBelow: 720,
    cell: (row) => formatDuration(row.avgVisitSeconds),
  },
];

type AssistantRow = Extract<
  Awaited<ReturnType<typeof getUmamiAiReferrals>>,
  { connected: true }
>["assistants"][number];

const ASSISTANT_COLUMNS: GridColumn<AssistantRow>[] = [
  {
    id: "assistant",
    header: "Assistant",
    width: "minmax(160px, 1fr)",
    cell: (row) => (
      <span className="font-medium">
        {ASSISTANT_LABELS[row.assistant] ?? row.assistant}
      </span>
    ),
  },
  {
    id: "referred",
    header: "Referred visits",
    width: "120px",
    align: "end",
    cell: (row) => formatCount(row.referredVisits),
  },
  {
    id: "bounce",
    header: "Bounce",
    width: "96px",
    align: "end",
    hideBelow: 640,
    cell: (row) => formatPercent(row.referredBounceRate),
  },
  {
    id: "tagged",
    header: "Tagged views",
    help: "Pageviews whose link carried the assistant's utm_source",
    width: "120px",
    align: "end",
    cell: (row) => formatCount(row.taggedViews),
  },
  {
    id: "seen",
    header: "Seen as",
    width: "minmax(160px, 1fr)",
    hideBelow: 760,
    cell: (row) => {
      const seen = [...row.hosts, ...row.utmSources].join(", ");
      return (
        <span className="text-xs text-(--o-ink-3)" title={seen}>
          {seen}
        </span>
      );
    },
  },
];

/** Organic search and AI assistant traffic, and the organic landing pages
 *  next to Search Console and Bing. */
export function SeoTab(props: AnalyticsTabProps) {
  const { projectId, dates } = props;
  const organicQuery = useQuery(
    overviewOptions(projectId, { ...dates, channel: "organic_search" }),
  );
  const enginesQuery = useQuery(searchEnginesOptions(projectId, dates));

  return (
    <>
      <Section
        title="Organic search"
        description="Visits referred by a search engine's own host. Paid clicks with a search referrer count too."
      >
        <LiveRead
          projectId={projectId}
          query={organicQuery}
          fallback="Couldn't load organic traffic."
        >
          {(organic) => (
            <>
              <StatTiles>
                <StatTile
                  label="Visits"
                  value={formatCount(organic.current.visits)}
                  delta={{
                    current: organic.current.visits,
                    previous: organic.previous.visits,
                  }}
                />
                <StatTile
                  label="Visitors"
                  value={formatCount(organic.current.visitors)}
                  delta={{
                    current: organic.current.visitors,
                    previous: organic.previous.visitors,
                  }}
                />
                <StatTile
                  label="Bounce rate"
                  value={formatPercent(organic.current.bounceRate)}
                />
                <StatTile
                  label="Avg. visit"
                  value={formatDuration(organic.current.avgVisitSeconds)}
                />
              </StatTiles>
              <div className="fk-chart">
                <DailyChart
                  data={organic.trend}
                  label="Organic visitors per day"
                  series={[{ key: "visitors", label: "Organic visitors" }]}
                />
              </div>
            </>
          )}
        </LiveRead>
        <LiveRead
          projectId={projectId}
          query={enginesQuery}
          fallback="Couldn't load visits by search engine."
        >
          {(result) =>
            result.engines.length === 0 ? (
              <p className="fk-pad fk-text">
                No search engine referred a visit in this period.
              </p>
            ) : (
              <DataGrid
                label="Visits by search engine"
                columns={ENGINE_COLUMNS}
                rows={result.engines}
                getRowId={(row) => row.engine}
              />
            )
          }
        </LiveRead>
      </Section>

      <AiAssistants projectId={projectId} dates={dates} />

      <Section
        title="Organic landing pages"
        description="Where search visits entered, with the same pages' Search Console and Bing numbers, matched by path."
      >
        <OrganicLandingsTable {...props} />
      </Section>
    </>
  );
}

function AiAssistants({
  projectId,
  dates,
}: Pick<AnalyticsTabProps, "projectId" | "dates">) {
  const query = useQuery(aiReferralsOptions(projectId, dates));
  return (
    <Section
      title="AI assistants"
      description="Visits from ChatGPT, Perplexity, Copilot, Gemini, Claude and others: by referrer host, and by the utm_source on the link (ChatGPT adds utm_source=chatgpt.com). A visit carrying both counts in both columns."
    >
      <LiveRead
        projectId={projectId}
        query={query}
        fallback="Couldn't load AI assistant traffic."
      >
        {(result) =>
          result.assistants.length === 0 ? (
            <p className="fk-pad fk-text">
              No visits from AI assistants recorded in this period.
              {result.utmReportAvailable
                ? ""
                : " This Umami can't run its UTM report, so only referrer hosts were checked."}
            </p>
          ) : (
            <>
              <DataGrid
                label="AI assistants"
                columns={ASSISTANT_COLUMNS}
                rows={result.assistants}
                getRowId={(row) => row.assistant}
              />
              <div className="fk-an-split">
                <div className="fk-pad">
                  <DailyChart
                    data={result.trend}
                    label="AI assistant visitors per day"
                    series={[
                      { key: "referred", label: "Referred" },
                      { key: "tagged", label: "Tagged (utm_source)" },
                    ]}
                  />
                </div>
                <div className="fk-pad">
                  <h3 className="o-sub-title">Landing pages</h3>
                  <BarList
                    rows={result.landingPages.map((row) => ({
                      label: row.path,
                      value: row.referred + row.tagged,
                    }))}
                  />
                </div>
              </div>
            </>
          )
        }
      </LiveRead>
    </Section>
  );
}
