import { formatNextCheck } from "../scheduleTime";
import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import {
  WarningIcon,
  ArchiveIcon,
  CaretRightIcon,
  ClockIcon,
  InfoIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  fmtInt,
  type GridColumn,
  Favicon,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { CountryFlag } from "@/client/components/CountryFlag";
import { LOCATIONS } from "@/client/features/keywords/locations";
import type { getRankTrackingConfigSummaries } from "@/serverFunctions/rank-tracking";
import {
  getLocationCountryCode,
  SERP_LANGUAGE_OPTIONS,
} from "@/shared/keyword-locations";
import {
  devicesLabel,
  isScheduledCheckQueued,
  QUEUED_CHECK_COPY,
  scheduleLabel,
} from "@/shared/rank-tracking";
import type { RankTrackingListSearch } from "@/types/schemas/rank-tracking-search";
import {
  getDomainListFilterOptions,
  type DomainListFilters,
} from "../RankTrackingFilters";
import { marketLabel, shortDate } from "./positions";

export type ConfigSummary = Awaited<
  ReturnType<typeof getRankTrackingConfigSummaries>
>[number];

function languageLabel(code: string) {
  return (
    SERP_LANGUAGE_OPTIONS.find((option) => option.code === code)?.label ?? code
  );
}

export function TrackerGrid({
  projectId,
  rows,
  all,
  onOpen,
  onArchive,
  loading = false,
}: {
  projectId: string;
  rows: ConfigSummary[];
  all: ConfigSummary[];
  onOpen: (summary: ConfigSummary) => void;
  onArchive: (summary: ConfigSummary) => void;
  /** Ghost rows in the table's own columns, so nothing moves when it fills. */
  loading?: boolean;
}) {
  // The language only tells apart trackers that differ by language alone;
  // otherwise it's noise.
  const showLanguage = (summary: ConfigSummary) =>
    all.some(
      (other) =>
        other.domain === summary.domain &&
        other.locationCode === summary.locationCode &&
        other.locationName === summary.locationName &&
        other.languageCode !== summary.languageCode,
    );

  const columns: GridColumn<ConfigSummary>[] = [
    {
      id: "domain",
      header: "Domain",
      width: "minmax(140px, 1.4fr)",
      ghost: (index) => (
        <span className="rt-domain">
          <span className="o-ghost" style={{ width: 16, height: 16 }} />
          <span
            className="o-ghost"
            style={{ width: `${[62, 48, 56][index % 3]}%` }}
          />
        </span>
      ),
      cell: (summary) => (
        <span className="rt-domain">
          <Favicon domain={summary.domain} />
          <Link
            to="/p/$projectId/rank-tracking/$configId"
            params={{ projectId, configId: summary.id }}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            title={summary.domain}
          >
            {summary.domain}
          </Link>
          {showLanguage(summary) ? (
            <span className="rt-dim">
              {languageLabel(summary.languageCode)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "market",
      header: "Location",
      width: "minmax(150px, 1fr)",
      hideBelow: 620,
      ghost: () => <span className="o-ghost" style={{ width: 96 }} />,
      cell: (summary) => (
        <span className="rt-market" title={summary.locationName ?? undefined}>
          <CountryFlag
            locationCode={getLocationCountryCode(summary)}
            className="o-flag"
          />
          <span>{marketLabel(summary)}</span>
        </span>
      ),
    },
    {
      id: "devices",
      header: "Devices",
      width: "136px",
      hideBelow: 980,
      ghost: () => <span className="o-ghost" style={{ width: 72 }} />,
      cell: (summary) => (
        <span className="rt-dim2">{devicesLabel(summary.devices)}</span>
      ),
    },
    {
      id: "keywords",
      header: "Keywords",
      width: "92px",
      align: "end",
      cell: (summary) =>
        summary.keywordCount > 0 ? (
          fmtInt(summary.keywordCount)
        ) : (
          <span className="o-nil">None yet</span>
        ),
    },
    {
      id: "schedule",
      header: "Schedule",
      width: "minmax(150px, 0.9fr)",
      hideBelow: 820,
      ghost: () => <span className="o-ghost" style={{ width: 88 }} />,
      cell: (summary) => (
        <span className="rt-dim2">
          {scheduleLabel(summary.scheduleInterval)}
          {summary.scheduleInterval !== "manual" && summary.nextCheckAt ? (
            <span
              className="rt-dim"
              title={`Next check ${formatNextCheck(summary.nextCheckAt)}`}
            >
              {" "}
              · next {shortDate(summary.nextCheckAt)}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: "last",
      header: "Last checked",
      width: "132px",
      hideBelow: 720,
      ghost: () => <span className="o-ghost" style={{ width: 72 }} />,
      cell: (summary) => <LastCheck summary={summary} />,
    },
  ];

  return (
    <DataGrid
      label="Tracked domains"
      columns={columns}
      rows={rows}
      getRowId={(summary) => summary.id}
      onRowOpen={onOpen}
      loading={loading}
      actionsWidth="76px"
      rowActions={(summary) => (
        <>
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-icon-btn rt-archive"
            aria-label={`Archive ${summary.domain}`}
            title="Archive domain"
            tabIndex={-1}
            onClick={() => onArchive(summary)}
          >
            <ArchiveIcon aria-hidden />
          </button>
          <CaretRightIcon className="rt-chev" aria-hidden />
        </>
      )}
    />
  );
}

function LastCheck({ summary }: { summary: ConfigSummary }) {
  if (summary.lastSkipReason) {
    return (
      <span
        className="rt-status"
        data-tone="warn"
        title={
          summary.lastSkipReason === "plan_required"
            ? "The last scheduled check was skipped: scheduled checks need a paid plan"
            : "The last scheduled check was skipped: not enough credits"
        }
      >
        <WarningIcon aria-hidden />
        Skipped
      </span>
    );
  }
  if (
    summary.nextCheckAt &&
    isScheduledCheckQueued(summary, summary.checkRunning, Date.now())
  ) {
    return (
      <span
        className="rt-status"
        title={`Due ${formatNextCheck(summary.nextCheckAt)}. ${QUEUED_CHECK_COPY}`}
      >
        <ClockIcon aria-hidden />
        Queued
      </span>
    );
  }
  if (!summary.lastRunCompletedAt) {
    return <span className="o-nil">Not yet</span>;
  }
  return (
    <span className="rt-status">
      {shortDate(summary.lastRunCompletedAt)}
      {summary.lastRunIncomplete ? (
        <span
          className="rt-incomplete"
          title="Some results from the last check are missing"
          aria-label="Last check incomplete"
        >
          <InfoIcon aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

export function ListFilters({
  all,
  search,
  filters,
  activeFilterCount,
  onChange,
  onClear,
}: {
  all: ConfigSummary[];
  search: RankTrackingListSearch;
  filters: DomainListFilters;
  activeFilterCount: number;
  onChange: (filters: DomainListFilters) => void;
  onClear: () => void;
}) {
  const options = useMemo(() => {
    const next = getDomainListFilterOptions(all);
    // A shared link can filter on a value no tracked domain has. Show it so
    // the select matches the URL.
    const { device, loc } = search;
    if (device && !next.devices.some((o) => o.value === device)) {
      next.devices.push({ value: device, label: devicesLabel(device) });
    }
    if (loc && !next.locations.some((o) => o.value === String(loc))) {
      next.locations.push({
        value: String(loc),
        label: LOCATIONS[loc] ?? String(loc),
      });
    }
    return next;
  }, [all, search]);
  const deviceItems = [
    { value: "all", label: "All devices" },
    ...options.devices,
  ];
  const locationItems = [
    { value: "all", label: "All countries" },
    ...options.locations,
  ];

  return (
    <div className="rt-list-filters">
      <label className="o-field rt-find">
        <MagnifyingGlassIcon aria-hidden />
        <input
          value={filters.query}
          placeholder="Find a domain or city"
          aria-label="Find a domain or city"
          onChange={(event) =>
            onChange({ ...filters, query: event.target.value })
          }
        />
        {filters.query ? (
          <button
            type="button"
            className="rt-field-clear"
            aria-label="Clear search"
            onClick={() => onChange({ ...filters, query: "" })}
          >
            <XIcon aria-hidden />
          </button>
        ) : null}
      </label>
      <Select
        items={deviceItems}
        value={filters.device}
        onValueChange={(value) => {
          if (
            value === "all" ||
            value === "both" ||
            value === "desktop" ||
            value === "mobile"
          ) {
            onChange({ ...filters, device: value });
          }
        }}
      >
        <SelectTrigger size="sm" aria-label="Device" className="rt-select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {deviceItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        items={locationItems}
        value={filters.locationCode}
        onValueChange={(value) => {
          if (value) onChange({ ...filters, locationCode: value });
        }}
      >
        <SelectTrigger size="sm" aria-label="Country" className="rt-select">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {locationItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {activeFilterCount > 0 ? (
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm"
          onClick={onClear}
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}
