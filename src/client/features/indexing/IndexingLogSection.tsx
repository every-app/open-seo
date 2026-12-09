import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { TrayIcon } from "@phosphor-icons/react";
import { GridFoot } from "@/client/components/GridParts";
import { QueryError } from "@/client/components/QueryState";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Btn,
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
import { GhostRows, Section } from "@/client/features/settings/optic/layout";
import { useDebouncedDraft } from "@/client/hooks/useDebouncedDraft";
import { getIndexingLog } from "@/serverFunctions/indexing";
import {
  URL_SUBMISSION_CHANNELS,
  URL_SUBMISSION_SOURCES,
  URL_SUBMISSION_STATUSES,
  type UrlSubmissionChannel,
  type UrlSubmissionSource,
  type UrlSubmissionStatus,
} from "@/shared/indexing";
import {
  CHANNEL_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  StatusBadge,
  formatDateTime,
  indexingQueryKeys,
} from "./indexingShared";

const PAGE_SIZE = 50;
const ALL = "all";

type LogRow = Awaited<ReturnType<typeof getIndexingLog>>["rows"][number];

const COLUMNS: GridColumn<LogRow>[] = [
  {
    id: "sent",
    header: "Sent",
    width: "160px",
    cell: (row) => (
      <span className="text-(--o-ink-2)">
        {formatDateTime(row.submittedAt)}
      </span>
    ),
  },
  {
    id: "url",
    header: "URL",
    width: "minmax(220px, 1.6fr)",
    cell: (row) => (
      <span className="fk-ix-url" title={row.url}>
        {row.url}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    width: "120px",
    cell: (row) => <StatusBadge status={row.status} />,
  },
  {
    id: "channel",
    header: "Channel",
    width: "104px",
    hideBelow: 760,
    cell: (row) =>
      row.channel ? (
        CHANNEL_LABELS[row.channel]
      ) : (
        <span className="o-nil">–</span>
      ),
  },
  {
    id: "source",
    header: "Source",
    width: "112px",
    hideBelow: 680,
    cell: (row) => SOURCE_LABELS[row.source],
  },
  {
    id: "detail",
    header: "Detail",
    width: "minmax(140px, 1fr)",
    hideBelow: 980,
    cell: (row) => {
      const detail =
        row.errorMessage ?? (row.httpStatus ? `HTTP ${row.httpStatus}` : "");
      return (
        <span className="text-(--o-ink-2)" title={detail}>
          {detail}
        </span>
      );
    },
  },
];

type Filters = {
  url: string;
  status: UrlSubmissionStatus | typeof ALL;
  source: UrlSubmissionSource | typeof ALL;
  channel: UrlSubmissionChannel | typeof ALL;
};

function FilterSelect<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: T | typeof ALL;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T | typeof ALL) => void;
}) {
  const items: { value: T | typeof ALL; label: string }[] = [
    { value: ALL, label: `Any ${label.toLowerCase()}` },
    ...options.map((option) => ({ value: option, label: labels[option] })),
  ];
  return (
    <Select<T | typeof ALL>
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type StatusCounts = Partial<Record<UrlSubmissionStatus, number>>;
const sent = (counts: StatusCounts) =>
  (counts.received ?? 0) + (counts.pending ?? 0);
const problems = (counts: StatusCounts) =>
  (counts.rejected ?? 0) + (counts.failed ?? 0) + (counts.throttled ?? 0);

const orUndefined = <T extends string>(value: T | typeof ALL) =>
  value === ALL ? undefined : value;

/** The ledger: every URL announced, newest first, with counts by status. */
export function IndexingLogSection({ projectId }: { projectId: string }) {
  const [filters, setFilters] = useState<Filters>({
    url: "",
    status: ALL,
    source: ALL,
    channel: ALL,
  });
  const [page, setPage] = useState(1);
  const update = (patch: Partial<Filters>) => {
    setFilters((previous) => ({ ...previous, ...patch }));
    setPage(1);
  };
  const [urlDraft, setUrlDraft] = useDebouncedDraft(filters.url, (url) =>
    update({ url }),
  );

  const log = useQuery({
    queryKey: [...indexingQueryKeys.log(projectId), filters, page],
    queryFn: () =>
      getIndexingLog({
        data: {
          projectId,
          url: filters.url || undefined,
          status: orUndefined(filters.status),
          source: orUndefined(filters.source),
          channel: orUndefined(filters.channel),
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  });

  const week = log.data?.counts.last7Days ?? {};
  const month = log.data?.counts.last30Days ?? {};

  const rows = log.data?.rows ?? [];
  const filtered =
    filters.url !== "" ||
    filters.status !== ALL ||
    filters.source !== ALL ||
    filters.channel !== ALL;

  return (
    <Section title="Submission log" flush>
      <StatTiles>
        <StatTile label="Announced, 7 days" value={String(sent(week))} />
        <StatTile label="Announced, 30 days" value={String(sent(month))} />
        <StatTile
          label="Refused or failed, 7 days"
          value={String(problems(week))}
          tone={problems(week) > 0 ? "destructive" : undefined}
        />
        <StatTile
          label="Skipped, 7 days"
          value={String(
            (week.skipped_duplicate ?? 0) + (week.skipped_quota ?? 0),
          )}
          hint="duplicates and over-quota"
        />
      </StatTiles>

      <div className="fk-tools">
        <input
          className="o-input"
          placeholder="Filter by URL"
          aria-label="Filter by URL"
          value={urlDraft}
          onChange={(event) => setUrlDraft(event.target.value)}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          options={URL_SUBMISSION_STATUSES}
          labels={STATUS_LABELS}
          onChange={(status) => update({ status })}
        />
        <FilterSelect
          label="Source"
          value={filters.source}
          options={URL_SUBMISSION_SOURCES}
          labels={SOURCE_LABELS}
          onChange={(source) => update({ source })}
        />
        <FilterSelect
          label="Channel"
          value={filters.channel}
          options={URL_SUBMISSION_CHANNELS}
          labels={CHANNEL_LABELS}
          onChange={(channel) => update({ channel })}
        />
      </div>

      {log.isError ? (
        <div className="fk-ix-body">
          <QueryError
            fallback="Could not load the submission log."
            onRetry={() => void log.refetch()}
            isRetrying={log.isFetching}
          />
        </div>
      ) : !log.data ? (
        <GhostRows rows={5} label="Loading the submission log" />
      ) : rows.length === 0 ? (
        <SectionMessage
          compact
          divider
          icon={TrayIcon}
          title={
            filtered
              ? "No submissions match these filters"
              : "No submissions yet"
          }
          actions={
            filtered ? (
              <Btn
                size="sm"
                onClick={() => {
                  setUrlDraft("");
                  update({
                    url: "",
                    status: ALL,
                    source: ALL,
                    channel: ALL,
                  });
                }}
              >
                Clear filters
              </Btn>
            ) : null
          }
        >
          {filtered
            ? null
            : "Every URL sent to IndexNow or Bing shows up here, newest first."}
        </SectionMessage>
      ) : (
        <>
          <DataGrid
            label="Submission log"
            columns={COLUMNS}
            rows={rows}
            getRowId={(row) => String(row.id)}
          />
          <GridFoot
            page={page}
            pageSize={PAGE_SIZE}
            totalCount={log.data.total}
            busy={log.isFetching}
            onPage={setPage}
          />
        </>
      )}
    </Section>
  );
}
