import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Btn, btnClass, Panel, Seg } from "@/client/components/optic";
import { QueryError } from "@/client/components/QueryState";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { AcquisitionTab } from "@/client/features/analytics/AcquisitionTab";
import {
  activeVisitorsOptions,
  analyticsDates,
  formatDay,
  type AnalyticsChannel,
} from "@/client/features/analytics/analyticsQueries";
import {
  AUDIENCE_VIEWS,
  BreakdownTab,
  PAGE_VIEWS,
} from "@/client/features/analytics/BreakdownTab";
import { EventsTab } from "@/client/features/analytics/EventsTab";
import { OverviewTab } from "@/client/features/analytics/OverviewTab";
import { SeoTab } from "@/client/features/analytics/SeoTab";
import { WebVitalsTab } from "@/client/features/analytics/WebVitalsTab";
import {
  GhostRows,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";
import { UmamiConnectionCard } from "@/client/features/umami/UmamiConnectionCard";
import { umamiConnectionOptions } from "@/client/features/umami/umamiQueries";
import {
  UMAMI_ANALYTICS_TABS,
  UMAMI_RANGES,
  type UmamiAnalyticsSearch,
  type UmamiRangePreset,
} from "@/types/schemas/umami";

const RANGE_LABELS: Record<UmamiRangePreset, string> = {
  last_7_days: "Last 7 days",
  last_28_days: "Last 28 days",
  last_90_days: "Last 90 days",
  last_6_months: "Last 6 months",
  last_12_months: "Last 12 months",
  custom: "Custom range",
};
const RANGE_ITEMS = UMAMI_RANGES.map((value) => ({
  value,
  label: RANGE_LABELS[value],
}));

const CHANNEL_OPTIONS: { value: AnalyticsChannel; label: string }[] = [
  { value: "all", label: "All traffic" },
  { value: "organic_search", label: "Organic search" },
];

const TAB_LABELS: Record<(typeof UMAMI_ANALYTICS_TABS)[number], string> = {
  overview: "Overview",
  seo: "SEO",
  pages: "Pages",
  acquisition: "Acquisition",
  events: "Events & conversions",
  audience: "Audience",
  vitals: "Web Vitals",
};
const TAB_OPTIONS = UMAMI_ANALYTICS_TABS.map((value) => ({
  value,
  label: TAB_LABELS[value],
}));

export type AnalyticsTabProps = {
  projectId: string;
  dates: { startDate: string; endDate: string };
  channel: AnalyticsChannel;
  search: UmamiAnalyticsSearch;
  onSearchChange: (update: Partial<UmamiAnalyticsSearch>) => void;
};

/**
 * The project's Umami analytics: overview, organic search (joined with
 * Search Console and Bing), pages, acquisition, events and conversions,
 * audience and Web Vitals, read live from the connected Umami website.
 */
export function AnalyticsPage({
  projectId,
  search,
  onSearchChange,
}: {
  projectId: string;
  search: UmamiAnalyticsSearch;
  onSearchChange: (update: Partial<UmamiAnalyticsSearch>) => void;
}) {
  const connectionQuery = useQuery(umamiConnectionOptions(projectId));
  const connection = connectionQuery.data;
  const connected = Boolean(connection?.connected);

  return (
    <WorkspacePage
      wide
      title="Analytics"
      description={
        connection?.connected && connection.website ? (
          <>
            <span className="break-all">
              {connection.website.name || connection.website.domain}
            </span>
            {" · "}
            {connection.mode === "cloud" ? "Umami Cloud" : "Self-hosted Umami"}
          </>
        ) : (
          "Visitors, sources, events and Web Vitals from Umami, next to your Search Console and Bing data."
        )
      }
      actions={
        connected ? (
          <>
            <ActiveNow projectId={projectId} />
            <Link
              to="/p/$projectId/settings/integrations"
              params={{ projectId }}
              hash="umami"
              className={btnClass("quiet", "sm")}
            >
              Manage connection
            </Link>
          </>
        ) : null
      }
      nav={
        connected ? (
          <div className="fk-tabs">
            <Seg
              label="Analytics view"
              value={search.tab ?? "overview"}
              options={TAB_OPTIONS}
              onChange={(tab) =>
                onSearchChange({
                  tab,
                  view: undefined,
                  q: undefined,
                  page: undefined,
                })
              }
            />
          </div>
        ) : null
      }
    >
      {connectionQuery.isPending ? (
        <Panel>
          <div className="fk-pad">
            <GhostRows rows={4} label="Loading analytics" />
          </div>
        </Panel>
      ) : !connection ? (
        <QueryError
          error={connectionQuery.error}
          fallback="Couldn't check this project's Umami connection."
          onRetry={() => void connectionQuery.refetch()}
          isRetrying={connectionQuery.isFetching}
        />
      ) : !connection.connected ? (
        <div className="fk-connect">
          <UmamiConnectionCard projectId={projectId} />
        </div>
      ) : (
        <AnalyticsBody
          projectId={projectId}
          search={search}
          onSearchChange={onSearchChange}
        />
      )}
    </WorkspacePage>
  );
}

function ActiveNow({ projectId }: { projectId: string }) {
  const activeQuery = useQuery(activeVisitorsOptions(projectId));
  const active = activeQuery.data;
  if (!active?.connected) return null;
  return (
    <span
      className="o-ws-status"
      data-tone="ok"
      title="Visitors seen in the last 5 minutes, on every host the Umami website tracks"
    >
      {active.activeVisitors} active now
    </span>
  );
}

function AnalyticsBody({
  projectId,
  search,
  onSearchChange,
}: {
  projectId: string;
  search: UmamiAnalyticsSearch;
  onSearchChange: (update: Partial<UmamiAnalyticsSearch>) => void;
}) {
  const range = search.range ?? "last_28_days";
  const channel = search.channel ?? "all";
  const tab = search.tab ?? "overview";
  const dates = analyticsDates(range, { from: search.from, to: search.to });
  const props: AnalyticsTabProps = {
    projectId,
    dates,
    channel,
    search,
    onSearchChange,
  };

  return (
    <>
      <div className="fk-an-scope">
        <p>
          {formatDay(dates.startDate)} – {formatDay(dates.endDate)} (UTC)
          {tab === "seo"
            ? " · Visits referred by search engines and AI assistants, whatever the traffic switch says."
            : ""}
        </p>
        <div className="fk-an-scope-ctl">
          {range === "custom" ? (
            <CustomRange
              key={`${dates.startDate}-${dates.endDate}`}
              dates={dates}
              onApply={(from, to) =>
                onSearchChange({ from, to, page: undefined })
              }
            />
          ) : null}
          <Seg
            label="Traffic"
            value={channel}
            options={CHANNEL_OPTIONS}
            onChange={(next) =>
              onSearchChange({ channel: next, page: undefined })
            }
          />
          <Select
            items={RANGE_ITEMS}
            value={range}
            onValueChange={(value) => {
              const next = UMAMI_RANGES.find((item) => item === value);
              if (!next) return;
              onSearchChange(
                next === "custom"
                  ? { range: next, from: dates.startDate, to: dates.endDate }
                  : { range: next, from: undefined, to: undefined },
              );
            }}
          >
            <SelectTrigger className="w-40" aria-label="Date range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGE_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {tab === "overview" ? (
        <OverviewTab {...props} />
      ) : tab === "seo" ? (
        <SeoTab {...props} />
      ) : tab === "pages" ? (
        <BreakdownTab key="pages" {...props} views={PAGE_VIEWS} />
      ) : tab === "acquisition" ? (
        <AcquisitionTab {...props} />
      ) : tab === "events" ? (
        <EventsTab {...props} />
      ) : tab === "audience" ? (
        <BreakdownTab key="audience" {...props} views={AUDIENCE_VIEWS} />
      ) : (
        <WebVitalsTab {...props} />
      )}
    </>
  );
}

function CustomRange({
  dates,
  onApply,
}: {
  dates: { startDate: string; endDate: string };
  onApply: (from: string, to: string) => void;
}) {
  const [from, setFrom] = useState(dates.startDate);
  const [to, setTo] = useState(dates.endDate);
  const valid = Boolean(from && to && from <= to);
  return (
    <form
      className="fk-an-custom"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) onApply(from, to);
      }}
    >
      <input
        type="date"
        className="o-input"
        aria-label="From"
        value={from}
        onChange={(event) => setFrom(event.target.value)}
      />
      <span aria-hidden>–</span>
      <input
        type="date"
        className="o-input"
        aria-label="To"
        value={to}
        onChange={(event) => setTo(event.target.value)}
      />
      <Btn type="submit" disabled={!valid}>
        Apply
      </Btn>
    </form>
  );
}
