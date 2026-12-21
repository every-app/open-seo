import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { z } from "zod";
import {
  DataGrid,
  fmtInt,
  Pager,
  Seg,
  SkeletonRows,
  type GridColumn,
} from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { formatCtr } from "@/client/features/search-performance/format";
import { getGa4DashboardDetails } from "@/serverFunctions/analytics";
import { ga4DashboardInput } from "@/types/schemas/dashboard";
import { PanelError, PanelLink } from "./parts";

type Input = z.infer<typeof ga4DashboardInput>;
type Row = Record<string, string | number | null>;

const views: Record<Input["view"], string> = {
  landing_pages: "Landing pages",
  page_performance: "Page views",
  channel_group: "Channels",
  source_medium: "Source / medium",
  campaign: "Campaigns",
  event: "Key events",
  event_and_landing_page: "Key events by landing page",
  device: "Devices",
  country: "Countries",
  new_vs_returning: "New vs returning",
  site_search: "Site searches",
  item: "Products",
};

const labels: Record<string, string> = {
  hostName: "Host",
  landingPage: "Landing page",
  pagePath: "Page",
  sessionDefaultChannelGroup: "Channel",
  sessionSourceMedium: "Source / medium",
  sessionCampaignName: "Campaign",
  eventName: "Event",
  deviceCategory: "Device",
  country: "Country",
  newVsReturning: "Visitor type",
  searchTerm: "Search term",
  itemName: "Product",
  itemId: "Item ID",
  sessions: "Sessions",
  activeUsers: "Active users",
  engagedSessions: "Engaged sessions",
  engagementRate: "Engagement rate",
  keyEvents: "Key events",
  sessionKeyEventRate: "Session key event rate",
  transactions: "Transactions",
  purchaseRevenue: "Revenue",
  screenPageViews: "Views",
  userEngagementDuration: "Engagement (s)",
  totalUsers: "Users",
  eventCount: "Searches",
  itemsViewed: "Views",
  itemsAddedToCart: "Added to cart",
  itemsPurchased: "Purchased",
  itemRevenue: "Item revenue",
};

function column(
  id: string,
  metric: boolean,
  currency: string | null,
): GridColumn<Row> {
  const revenue = id.endsWith("Revenue");
  return {
    id,
    header:
      revenue && currency ? `${labels[id]} (${currency})` : (labels[id] ?? id),
    width: metric
      ? id === "sessionKeyEventRate"
        ? "176px"
        : "144px"
      : "minmax(180px, 2fr)",
    align: metric ? "end" : "start",
    cell: (row) => {
      const value = row[id];
      if (value == null || value === "") return "–";
      if (typeof value === "string")
        return (
          <span className="truncate" title={value}>
            {value}
          </span>
        );
      if (id.endsWith("Rate")) return formatCtr(value);
      return revenue ? value.toFixed(2) : fmtInt(value);
    },
  };
}

export function DashboardAnalytics({ projectId }: { projectId: string }) {
  const [view, setView] = useState<Input["view"]>("landing_pages");
  const [days, setDays] = useState<Input["days"]>(28);
  const [channel, setChannel] = useState<Input["channel"]>("organic_search");
  const [page, setPage] = useState(1);
  const allOnly = [
    "channel_group",
    "source_medium",
    "campaign",
    "site_search",
  ].includes(view);
  const data = {
    projectId,
    view,
    days,
    channel: allOnly ? ("all" as const) : channel,
    page,
  };
  const query = useQuery({
    queryKey: ["dashboardAnalyticsReport", projectId, "details", data],
    queryFn: () => getGa4DashboardDetails({ data }),
    retry: false,
  });
  const report = query.data?.connected ? query.data : null;
  // Keep the page pinned beside its first metric on narrow screens.
  const columns = report
    ? [
        ...report.dimensions
          .filter((id) => id !== "hostName")
          .map((id) => column(id, false, report.currency)),
        ...report.metrics.map((id) => column(id, true, report.currency)),
      ]
    : [];
  if (report?.dimensions.includes("hostName")) {
    columns.push(column("hostName", false, report.currency));
  }
  return (
    <section
      className="o-panel o-results o-thick o-cast o-dash-table"
      aria-label="Google Analytics"
    >
      <header className="o-res-head">
        <Select
          items={views}
          value={view}
          onValueChange={(value) => {
            if (value) {
              setView(value);
              setPage(1);
            }
          }}
        >
          <SelectTrigger aria-label="Analytics report">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ga4DashboardInput.shape.view.options.map((id) => (
              <SelectItem key={id} value={id}>
                {views[id]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Seg<Input["days"]>
          label="Last complete days"
          size="sm"
          options={[
            { value: 7, label: "7 days" },
            { value: 28, label: "28 days" },
            { value: 90, label: "90 days" },
          ]}
          value={days}
          onChange={(value) => {
            setDays(value);
            setPage(1);
          }}
        />
        {!allOnly && (
          <Seg<Input["channel"]>
            label="Traffic"
            size="sm"
            options={[
              { value: "organic_search", label: "Organic search" },
              { value: "all", label: "All traffic" },
            ]}
            value={channel}
            onChange={(value) => {
              setChannel(value);
              setPage(1);
            }}
          />
        )}
        <span className="o-grow" />
        <PanelLink
          to="/p/$projectId/settings/integrations"
          params={{ projectId }}
          hash="analytics"
        >
          Manage
        </PanelLink>
      </header>
      <p className="o-dash-desc" aria-live="polite">
        Google Analytics
        {report && (
          <>
            {" · "}
            {report.property}
            {" · "}
            <span className="whitespace-nowrap">
              {report.startDate} – {report.endDate}
            </span>
          </>
        )}
        {allOnly && " · All traffic"}
        {report?.limited &&
          " · Google Analytics limited the data in this report."}
      </p>
      {query.isError ? (
        <PanelError
          title="Couldn't load Google Analytics"
          error={query.error}
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <SkeletonRows label={`Loading ${views[view]}`} />
      ) : !report ? (
        <PanelError title="Connect Google Analytics and make it active in project settings." />
      ) : report.rows.length === 0 ? (
        <div className="o-msg o-msg-divider">
          <h3>No results for this period and traffic selection</h3>
        </div>
      ) : (
        <>
          <DataGrid
            label={views[view]}
            columns={columns}
            rows={report.rows}
            getRowId={(row) =>
              JSON.stringify(report.dimensions.map((id) => row[id]))
            }
            scrollX
          />
          <footer className="o-res-foot">
            <span className="o-tnum">
              {fmtInt(report.total)} {report.total === 1 ? "row" : "rows"}
            </span>
            <Pager page={page} pageCount={report.pages} onPage={setPage} />
          </footer>
        </>
      )}
    </section>
  );
}
