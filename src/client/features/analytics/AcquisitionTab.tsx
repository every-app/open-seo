import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  DataGrid,
  Panel,
  Seg,
  type GridColumn,
} from "@/client/components/optic";
import { StatTile, StatTiles } from "@/client/components/StatTile";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/client/components/ui/sheet";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import { BarList, LiveRead } from "@/client/features/analytics/AnalyticsParts";
import {
  campaignDetailOptions,
  campaignsOptions,
  formatDuration,
  formatPercent,
  type AnalyticsDates,
  type CampaignField,
} from "@/client/features/analytics/analyticsQueries";
import { BreakdownTab } from "@/client/features/analytics/BreakdownTab";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import type { getUmamiCampaigns } from "@/serverFunctions/umamiAnalytics";

const VIEWS = [
  { value: "channel", label: "Channels" },
  { value: "referrer", label: "Referrers" },
  { value: "utm", label: "UTM" },
  { value: "campaigns", label: "Campaigns" },
] as const;
type View = (typeof VIEWS)[number]["value"];

const FIELD_LABELS: Record<CampaignField, string> = {
  utm_source: "Source",
  utm_medium: "Medium",
  utm_campaign: "Campaign",
  utm_content: "Content",
  utm_term: "Term",
};

type Selected = { field: CampaignField; value: string };

type Combination = Extract<
  Awaited<ReturnType<typeof getUmamiCampaigns>>,
  { connected: true }
>["combinations"][number];

/** The campaign a combination opens: its campaign, else its source. */
function combinationTarget(row: Combination): Selected | null {
  return row.campaign
    ? { field: "utm_campaign", value: row.campaign }
    : row.source
      ? { field: "utm_source", value: row.source }
      : null;
}

const COMBINATION_COLUMNS: GridColumn<Combination>[] = [
  {
    id: "source",
    header: "Source",
    width: "minmax(120px, 1fr)",
    cell: (row) => row.source ?? "—",
  },
  {
    id: "medium",
    header: "Medium",
    width: "minmax(100px, 1fr)",
    cell: (row) => row.medium ?? "—",
  },
  {
    id: "campaign",
    header: "Campaign",
    width: "minmax(120px, 1fr)",
    cell: (row) => row.campaign ?? "—",
  },
  {
    id: "content",
    header: "Content",
    width: "minmax(100px, 1fr)",
    hideBelow: 640,
    cell: (row) => (
      <span className="text-(--o-ink-3)">{row.content ?? "—"}</span>
    ),
  },
  {
    id: "visits",
    header: "Visits",
    width: "96px",
    align: "end",
    cell: (row) => formatCount(row.count),
  },
];

/** Umami's channels and referrers, and UTM campaigns with their landing
 *  pages and conversions. */
export function AcquisitionTab(props: AnalyticsTabProps) {
  const { search, onSearchChange } = props;
  const view: View =
    VIEWS.find((item) => item.value === search.view)?.value ?? "channel";
  const switcher = (
    <Seg
      label="Acquisition view"
      value={view}
      options={[...VIEWS]}
      onChange={(next) =>
        onSearchChange({ view: next, page: undefined, q: undefined })
      }
    />
  );
  if (view === "channel")
    return (
      <BreakdownTab
        key="channel"
        {...props}
        switcher={switcher}
        views={[{ value: "channel", label: "Channels", column: "Channel" }]}
      />
    );
  if (view === "referrer")
    return (
      <BreakdownTab
        key="referrer"
        {...props}
        switcher={switcher}
        views={[{ value: "referrer", label: "Referrers", column: "Referrer" }]}
      />
    );
  return (
    <Panel className="o-results">
      <header className="o-res-head">{switcher}</header>
      <Campaigns {...props} view={view} />
    </Panel>
  );
}

function Campaigns({
  projectId,
  dates,
  view,
}: AnalyticsTabProps & { view: "utm" | "campaigns" }) {
  const [selected, setSelected] = useState<Selected | null>(null);
  const query = useQuery(campaignsOptions(projectId, dates));
  return (
    <>
      <LiveRead
        projectId={projectId}
        query={query}
        fallback="Couldn't load UTM campaigns from Umami."
      >
        {(result) =>
          view === "utm" ? (
            <div className="fk-pad">
              {!result.utmReportAvailable ? (
                <p className="fk-text">
                  This Umami can&rsquo;t run its UTM report. The Campaigns view
                  still shows UTM combinations from landing URLs.
                </p>
              ) : null}
              <p className="fk-text">
                Pageviews per UTM value, all traffic. Choose a value to see its
                landing pages and events.
              </p>
              <div className="fk-an-lists">
                {result.fields.map((field) => (
                  <div key={field.field}>
                    <h3 className="o-sub-title">{FIELD_LABELS[field.field]}</h3>
                    <BarList
                      rows={field.rows.slice(0, 15).map((row) => ({
                        label: row.value,
                        value: row.views,
                      }))}
                      empty="No tagged links in this range."
                      onSelect={(value) =>
                        setSelected({ field: field.field, value })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : result.combinations.length === 0 ? (
            <p className="fk-pad fk-text">
              No landing URL carried UTM parameters in this range.
            </p>
          ) : (
            <>
              <p className="fk-tools">
                Source, medium and campaign combinations read from landing URLs,
                in visits. Choose a row to see the campaign&rsquo;s landing
                pages and events.
              </p>
              <DataGrid
                label="UTM combinations"
                columns={COMBINATION_COLUMNS}
                rows={result.combinations}
                getRowId={(row) => JSON.stringify(row)}
                onRowOpen={(row) => {
                  const target = combinationTarget(row);
                  if (target) setSelected(target);
                }}
              />
            </>
          )
        }
      </LiveRead>
      <CampaignSheet
        projectId={projectId}
        dates={dates}
        selected={selected}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

function CampaignSheet({
  projectId,
  dates,
  selected,
  onClose,
}: {
  projectId: string;
  dates: AnalyticsDates;
  selected: Selected | null;
  onClose: () => void;
}) {
  const query = useQuery({
    ...campaignDetailOptions(projectId, {
      ...dates,
      field: selected?.field ?? "utm_campaign",
      value: selected?.value ?? "",
    }),
    enabled: selected !== null,
  });
  return (
    <Sheet
      open={selected !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="break-all pr-8">
            {selected
              ? `${FIELD_LABELS[selected.field]}: ${selected.value}`
              : ""}
          </SheetTitle>
          <SheetDescription>
            Visits whose landing URL carried this UTM value, for the selected
            dates.
          </SheetDescription>
        </SheetHeader>
        <div className="fk-an-sheet">
          {selected ? (
            <LiveRead
              projectId={projectId}
              query={query}
              frame="none"
              fallback="Couldn't load this campaign from Umami."
            >
              {(detail) => (
                <>
                  <StatTiles>
                    <StatTile
                      label="Visits"
                      value={formatCount(detail.totals.visits)}
                    />
                    <StatTile
                      label="Visitors"
                      value={formatCount(detail.totals.visitors)}
                    />
                    <StatTile
                      label="Bounce rate"
                      value={formatPercent(detail.totals.bounceRate)}
                    />
                    <StatTile
                      label="Avg. visit"
                      value={formatDuration(detail.totals.avgVisitSeconds)}
                    />
                  </StatTiles>
                  <div className="space-y-2">
                    <h3 className="o-sub-title">Landing pages</h3>
                    <BarList
                      rows={detail.landingPages.map((row) => ({
                        label: row.name,
                        value: row.visits ?? row.count ?? 0,
                      }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <h3 className="o-sub-title">Events</h3>
                    <BarList
                      rows={detail.events.map((row) => ({
                        label: row.event,
                        value: row.count,
                      }))}
                      empty="No custom events from these visits."
                    />
                  </div>
                </>
              )}
            </LiveRead>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
