import { useState } from "react";
import { sort } from "remeda";
import { useQuery } from "@tanstack/react-query";
import { CursorClickIcon } from "@phosphor-icons/react";
import {
  DataGrid,
  Panel,
  PanelHead,
  SectionMessage,
  Seg,
  type GridColumn,
} from "@/client/components/optic";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/client/components/ui/sheet";
import { DailyChart } from "@/client/features/analytics/AnalyticsCharts";
import type { AnalyticsTabProps } from "@/client/features/analytics/AnalyticsPage";
import { BarList, LiveRead } from "@/client/features/analytics/AnalyticsParts";
import {
  eventDetailOptions,
  eventListOptions,
} from "@/client/features/analytics/analyticsQueries";
import { FunnelsPanel } from "@/client/features/analytics/FunnelsPanel";
import {
  AttributionPanel,
  JourneyPanel,
} from "@/client/features/analytics/ReportPanels";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";
import type { getUmamiEventList } from "@/serverFunctions/umamiAnalytics";

const VIEWS = [
  { value: "events", label: "Events" },
  { value: "funnels", label: "Funnels" },
  { value: "journeys", label: "Journeys" },
  { value: "attribution", label: "Attribution" },
] as const;
type View = (typeof VIEWS)[number]["value"];

/** Daily points as chart rows, one key per event (`e0`, `e1`...) so event
 *  names never become CSS identifiers. */
function seriesRows(
  points: Array<{ event: string; date: string; count: number }>,
  events: string[],
) {
  const byDate = new Map<string, Record<string, number | string>>();
  for (const point of points) {
    const index = events.indexOf(point.event);
    if (index < 0) continue;
    const row = byDate.get(point.date) ?? { date: point.date };
    row[`e${index}`] = point.count;
    byDate.set(point.date, row);
  }
  return sort([...byDate.values()], (a, b) =>
    String(a.date).localeCompare(String(b.date)),
  );
}

type EventRow = Extract<
  Awaited<ReturnType<typeof getUmamiEventList>>,
  { connected: true }
>["rows"][number];

/** The percent change against the previous period, when there was one. */
function eventChange(row: EventRow): number | null {
  const previous = row.previousCount ?? null;
  return previous && previous > 0
    ? Math.round(((row.count - previous) / previous) * 100)
    : null;
}

const EVENT_COLUMNS: GridColumn<EventRow>[] = [
  {
    id: "event",
    header: "Event",
    width: "minmax(180px, 1fr)",
    cell: (row) => <span className="font-medium">{row.event}</span>,
  },
  {
    id: "count",
    header: "Count",
    width: "104px",
    align: "end",
    cell: (row) => formatCount(row.count),
  },
  {
    id: "before",
    header: "Before",
    width: "104px",
    align: "end",
    cell: (row) => (
      <span className="text-(--o-ink-3)">
        {row.previousCount == null ? "—" : formatCount(row.previousCount)}
      </span>
    ),
  },
  {
    id: "change",
    header: "Change",
    width: "96px",
    align: "end",
    cell: (row) => {
      const change = eventChange(row);
      if (change === null) return "—";
      return (
        <span
          className={
            change > 0
              ? "text-(--o-good)"
              : change < 0
                ? "text-(--o-bad)"
                : undefined
          }
        >
          {change > 0 ? "+" : ""}
          {change}%
        </span>
      );
    },
  },
];

export function EventsTab(props: AnalyticsTabProps) {
  const { search, onSearchChange } = props;
  const view: View =
    VIEWS.find((item) => item.value === search.view)?.value ?? "events";
  return (
    <>
      <div className="fk-an-views">
        <Seg
          label="Events view"
          value={view}
          options={[...VIEWS]}
          onChange={(next) => onSearchChange({ view: next })}
        />
      </div>
      {view === "events" ? (
        <EventList {...props} />
      ) : view === "funnels" ? (
        <FunnelsPanel {...props} />
      ) : view === "journeys" ? (
        <JourneyPanel {...props} />
      ) : (
        <AttributionPanel {...props} />
      )}
    </>
  );
}

function EventList({ projectId, dates, channel }: AnalyticsTabProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const query = useQuery(eventListOptions(projectId, { ...dates, channel }));
  return (
    <Panel className="o-results">
      <PanelHead title="Custom events" />
      <LiveRead
        projectId={projectId}
        query={query}
        fallback="Couldn't load custom events from Umami."
      >
        {(result) => {
          if (result.rows.length === 0) {
            return (
              <SectionMessage
                divider
                icon={CursorClickIcon}
                title="No custom events recorded in this range"
              >
                Track them with Umami&rsquo;s <code>data-umami-event</code>{" "}
                attribute or <code>umami.track()</code>.
              </SectionMessage>
            );
          }
          const charted = [
            ...new Set(result.points.map((point) => point.event)),
          ].slice(0, 10);
          return (
            <>
              {charted.length > 0 ? (
                <div className="fk-chart">
                  <DailyChart
                    data={seriesRows(result.points, charted)}
                    label="Top custom events per day"
                    series={charted.map((event, index) => ({
                      key: `e${index}`,
                      label: event,
                    }))}
                  />
                </div>
              ) : null}
              <DataGrid
                label="Custom events"
                columns={EVENT_COLUMNS}
                rows={result.rows}
                getRowId={(row) => row.event}
                currentRowId={selected}
                onRowOpen={(row) => setSelected(row.event)}
              />
            </>
          );
        }}
      </LiveRead>
      <EventSheet
        projectId={projectId}
        scope={{ ...dates, channel }}
        event={selected}
        onClose={() => setSelected(null)}
      />
    </Panel>
  );
}

function EventSheet({
  projectId,
  scope,
  event,
  onClose,
}: {
  projectId: string;
  scope: AnalyticsTabProps["dates"] & {
    channel: AnalyticsTabProps["channel"];
  };
  event: string | null;
  onClose: () => void;
}) {
  const query = useQuery({
    ...eventDetailOptions(projectId, { ...scope, event: event ?? "" }),
    enabled: event !== null,
  });
  return (
    <Sheet
      open={event !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="break-all pr-8">{event}</SheetTitle>
          <SheetDescription>
            Daily count and the properties recorded with this event (top ten
            properties, ten values each).
          </SheetDescription>
        </SheetHeader>
        <div className="fk-an-sheet">
          {event ? (
            <LiveRead
              projectId={projectId}
              query={query}
              frame="none"
              fallback="Couldn't load this event from Umami."
            >
              {(detail) => (
                <>
                  <DailyChart
                    className="h-40"
                    data={detail.points}
                    label={`${event} per day`}
                    series={[{ key: "count", label: "Count" }]}
                  />
                  {detail.properties.length === 0 ? (
                    <p className="fk-text">
                      No properties recorded with this event.
                    </p>
                  ) : (
                    detail.properties.map((property) => (
                      <div key={property.name} className="space-y-2">
                        <h3 className="o-sub-title">
                          {property.name}
                          {property.moreValues > 0 ? (
                            <span className="ml-2 text-xs font-normal text-(--o-ink-3)">
                              +{property.moreValues} more values
                            </span>
                          ) : null}
                        </h3>
                        <BarList
                          rows={property.values.map((value) => ({
                            label: value.value,
                            value: value.count,
                          }))}
                        />
                      </div>
                    ))
                  )}
                  {detail.moreProperties > 0 ? (
                    <p className="text-xs text-(--o-ink-3)">
                      {detail.moreProperties} more properties not shown.
                    </p>
                  ) : null}
                </>
              )}
            </LiveRead>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
