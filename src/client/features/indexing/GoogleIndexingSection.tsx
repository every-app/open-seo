import { useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Btn,
  btnClass,
  DataGrid,
  SectionMessage,
  type GridColumn,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { DailyLineChart } from "@/client/features/bing/BingCharts";
import {
  getIndexingStatus,
  reinspectIndexingUrls,
} from "@/serverFunctions/indexing";
import { searchConsoleInspectionUrl } from "@/shared/gsc";
import {
  INDEXING_PROBLEM_KINDS,
  type IndexingProblemKind,
} from "@/shared/indexing";
import {
  GhostRows,
  LoadError,
  Note,
  Section,
} from "@/client/features/settings/optic/layout";
import { formatDateTime, indexingQueryKeys } from "./indexingShared";

type Status = Awaited<ReturnType<typeof getIndexingStatus>>;
type TemplateRow = Status["byTemplate"][number];
type ProblemRow = Status["problems"][number];

const SHOWN_TEMPLATES = 15;
const PROBLEM_ROWS = 100;
const ALL = "all";

const PROBLEM_LABELS: Record<IndexingProblemKind, string> = {
  lost_indexing: "Dropped from index",
  noindex: "Noindex",
  fetch_error: "Fetch error",
  canonical_mismatch: "Other canonical",
  not_indexed_after_days: "Not indexed after 7 days",
  inspection_failed: "Inspection failed",
};

const trendConfig = {
  indexed: { label: "Indexed", color: "var(--o-kd-1)" },
  notIndexed: { label: "Not indexed", color: "var(--o-kd-2)" },
};

function formatCount(value: number) {
  return value.toLocaleString();
}

const count = (value: (row: TemplateRow) => number) => (row: TemplateRow) =>
  formatCount(value(row));

const TEMPLATE_COLUMNS: GridColumn<TemplateRow>[] = [
  {
    id: "template",
    header: "URL template",
    width: "minmax(200px, 1fr)",
    cell: (row) => (
      <span className="fk-ix-url" title={row.template}>
        {row.template}
      </span>
    ),
  },
  {
    id: "urls",
    header: "URLs",
    width: "96px",
    align: "end",
    cell: count((row) => row.urls),
  },
  {
    id: "indexed",
    header: "Indexed",
    width: "96px",
    align: "end",
    cell: count((row) => row.indexed),
  },
  {
    id: "notIndexed",
    header: "Not indexed",
    width: "112px",
    align: "end",
    cell: count((row) => row.notIndexed),
  },
  {
    id: "notInspected",
    header: "Not inspected",
    width: "120px",
    align: "end",
    hideBelow: 560,
    cell: count((row) => row.notInspected),
  },
];

function problemColumns(siteUrl: string): GridColumn<ProblemRow>[] {
  return [
    {
      id: "url",
      header: "URL",
      width: "minmax(220px, 1.4fr)",
      cell: (row) => (
        <SafeExternalLink
          url={searchConsoleInspectionUrl(siteUrl, row.url)}
          label={row.url}
          className="fk-ix-url"
        />
      ),
    },
    {
      id: "problems",
      header: "Problems",
      width: "minmax(160px, 1fr)",
      cell: (row) => (
        <span
          className="fk-ix-tags"
          title={row.kinds.map((kind) => PROBLEM_LABELS[kind]).join(", ")}
        >
          {row.kinds.map((kind) => (
            <span key={kind} className="o-ws-tag">
              {PROBLEM_LABELS[kind]}
            </span>
          ))}
        </span>
      ),
    },
    {
      id: "coverage",
      header: "Coverage",
      width: "minmax(140px, 1fr)",
      hideBelow: 900,
      cell: (row) => {
        const text = row.coverageState ?? row.lastError;
        return text ? (
          <span className="text-(--o-ink-2)" title={text}>
            {text}
          </span>
        ) : (
          <span className="o-nil">–</span>
        );
      },
    },
    {
      id: "canonical",
      header: "Google canonical",
      width: "minmax(140px, 1fr)",
      hideBelow: 1100,
      cell: (row) =>
        row.googleCanonical && row.googleCanonical !== row.userCanonical ? (
          <span
            className="fk-ix-url text-(--o-ink-2)"
            title={row.googleCanonical}
          >
            {row.googleCanonical}
          </span>
        ) : (
          <span className="o-nil">–</span>
        ),
    },
    {
      id: "firstSeen",
      header: "First seen",
      width: "150px",
      hideBelow: 700,
      cell: (row) => (
        <span className="text-(--o-ink-2)">
          {formatDateTime(row.firstSeenAt)}
        </span>
      ),
    },
  ];
}

/** Which sitemap URLs Google has indexed, from the daily URL inspections. */
export function GoogleIndexingSection({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<IndexingProblemKind | typeof ALL>(ALL);
  const status = useQuery({
    queryKey: [...indexingQueryKeys.googleStatus(projectId), problem],
    queryFn: () =>
      getIndexingStatus({
        data: {
          projectId,
          problem: problem === ALL ? undefined : problem,
          notIndexedDays: 7,
          limit: PROBLEM_ROWS,
        },
      }),
    placeholderData: keepPreviousData,
  });
  const reinspect = useMutation({
    mutationFn: (url: string) =>
      reinspectIndexingUrls({ data: { projectId, urls: [url] } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        toast.error(result.problem);
        return;
      }
      if (result.failed > 0)
        toast.error("Search Console could not inspect it.");
      else toast.success("Inspected again.");
      await queryClient.invalidateQueries({
        queryKey: indexingQueryKeys.googleStatus(projectId),
      });
    },
    onError: () => toast.error("Could not inspect the URL."),
  });

  const data = status.data;
  const problemItems = [
    { value: ALL, label: "Any problem" },
    ...INDEXING_PROBLEM_KINDS.map((kind) => ({
      value: kind,
      label: `${PROBLEM_LABELS[kind]} (${data?.problemCounts[kind] ?? 0})`,
    })),
  ];

  return (
    <Section
      title="Google indexing"
      description="OpenSEO checks the URLs in your sitemaps with Search Console's URL Inspection every day, within Google's daily quota: new URLs first, then URLs not indexed yet, and indexed ones weekly."
      flush
    >
      {status.isError && (
        <LoadError
          fallback="Could not load Google indexing."
          onRetry={() => void status.refetch()}
          retrying={status.isFetching}
        />
      )}
      {!data && status.isPending ? (
        <GhostRows rows={3} label="Loading Google indexing" />
      ) : null}
      {data && !data.siteUrl && (
        <SectionMessage
          compact
          icon={MagnifyingGlassIcon}
          title="Search Console isn't connected"
          actions={
            <Link
              className={btnClass("secondary", "sm")}
              to="/p/$projectId/settings/integrations"
              params={{ projectId }}
              hash="search-console"
            >
              Connect Search Console
            </Link>
          }
        >
          Connect Search Console to see which of your sitemap URLs Google has
          indexed.
        </SectionMessage>
      )}
      {data?.siteUrl && (
        <>
          <StatTiles>
            <StatTile
              label="Sitemap URLs"
              value={formatCount(data.totals.monitored)}
              hint={`${data.monitor.inspectionsToday}/${data.monitor.dailyBudget} inspections today`}
            />
            <StatTile
              label="Indexed"
              value={formatCount(data.totals.indexed)}
              tone="success"
            />
            <StatTile
              label="Not indexed"
              value={formatCount(data.totals.notIndexed)}
              tone={data.totals.notIndexed > 0 ? "destructive" : undefined}
            />
            <StatTile
              label="Not inspected yet"
              value={formatCount(data.totals.notInspected)}
              hint={`Last run ${formatDateTime(data.monitor.lastRunAt)}`}
            />
          </StatTiles>
          {data.monitor.lastError && (
            <Note tone="bad">{data.monitor.lastError}</Note>
          )}
          {data.trend.length > 1 && (
            <div className="fk-chart">
              <DailyLineChart
                data={data.trend}
                config={trendConfig}
                label="Indexed and not indexed sitemap URLs per day"
                lines={[{ key: "indexed" }, { key: "notIndexed" }]}
              />
            </div>
          )}

          {data.byTemplate.length > 0 && (
            <>
              <div className="fk-ix-head">
                <h3>By URL template</h3>
              </div>
              <DataGrid
                label="Indexing by URL template"
                columns={TEMPLATE_COLUMNS}
                rows={data.byTemplate.slice(0, SHOWN_TEMPLATES)}
                getRowId={(row) => row.template}
              />
            </>
          )}

          <div className="fk-ix-head">
            <h3>
              Problems
              <span className="o-count">{formatCount(data.problemTotal)}</span>
            </h3>
            <span className="o-grow" />
            <Select<IndexingProblemKind | typeof ALL>
              items={problemItems}
              value={problem}
              onValueChange={(next) => {
                if (next !== null) setProblem(next);
              }}
            >
              <SelectTrigger size="sm" aria-label="Problem">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {problemItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {data.problems.length === 0 ? (
            <SectionMessage compact divider title="No problems found" />
          ) : (
            <DataGrid
              label="Indexing problems"
              columns={problemColumns(data.siteUrl)}
              rows={data.problems}
              getRowId={(row) => row.url}
              actionsVisible
              actionsWidth="124px"
              rowActions={(row) => (
                <Btn
                  size="sm"
                  disabled={reinspect.isPending}
                  onClick={() => reinspect.mutate(row.url)}
                >
                  Inspect now
                </Btn>
              )}
            />
          )}
        </>
      )}
    </Section>
  );
}
