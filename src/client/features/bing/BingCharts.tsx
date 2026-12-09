import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/client/components/ui/chart";
import { GoogleUpdateMarkers } from "@/client/components/GoogleUpdateMarkers";
import { formatBingTick } from "@/client/features/bing/bingQueries";
import { formatCount } from "@/client/features/search-performance/SearchPerformanceColumns";

const compactFormat = new Intl.NumberFormat("en-US", { notation: "compact" });

function formatAxis(value: unknown): string {
  return typeof value === "number" ? compactFormat.format(value) : "";
}

// Recharts measures tick labels with the font size to decide which fit, so
// it is a prop. The container colours the ticks and grid from Optic's tokens.
const AXIS = {
  tick: { fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const;

type SeriesLine = { key: string; axis?: "left" | "right" };

/**
 * A daily line chart, with Google's core and spam updates as dashed
 * hairlines. Series on the right axis have their own scale, for counts far
 * smaller than the left-axis ones. `config` keys must be safe CSS
 * identifiers (they name colour variables).
 */
export function DailyLineChart({
  data,
  config,
  lines,
  label,
  className = "h-56",
}: {
  data: Array<Record<string, unknown>>;
  config: ChartConfig;
  lines: SeriesLine[];
  label: string;
  className?: string;
}) {
  const hasRightAxis = lines.some((line) => line.axis === "right");
  return (
    <ChartContainer config={config} className={className} aria-label={label}>
      <LineChart data={data} margin={{ left: 8, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          {...AXIS}
          dataKey="date"
          minTickGap={32}
          tickFormatter={formatBingTick}
        />
        <YAxis {...AXIS} yAxisId="left" width={44} tickFormatter={formatAxis} />
        {hasRightAxis ? (
          <YAxis
            {...AXIS}
            yAxisId="right"
            orientation="right"
            width={44}
            tickFormatter={formatAxis}
          />
        ) : null}
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(value: unknown) => formatBingTick(value)}
              valueFormatter={(value) => formatCount(Number(value))}
            />
          }
        />
        {lines.length > 1 ? (
          <ChartLegend content={<ChartLegendContent />} />
        ) : null}
        <GoogleUpdateMarkers
          dates={data.flatMap((point) =>
            typeof point.date === "string" ? [point.date] : [],
          )}
          yAxisId="left"
        />
        {lines.map((line) => (
          <Line
            key={line.key}
            yAxisId={line.axis ?? "left"}
            type="monotone"
            dataKey={line.key}
            stroke={`var(--color-${line.key})`}
            strokeWidth={1.75}
            dot={false}
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}

const trafficConfig = {
  clicks: { label: "Clicks", color: "var(--chart-1)" },
  impressions: { label: "Impressions", color: "var(--chart-2)" },
} satisfies ChartConfig;

/** Daily clicks and impressions; Bing's and Search Console's share it. */
export function SearchTrafficChart({
  data,
  label,
}: {
  data: Array<{ date: string; clicks: number; impressions: number }>;
  label: string;
}) {
  return (
    <DailyLineChart
      data={data}
      config={trafficConfig}
      label={label}
      lines={[{ key: "clicks" }, { key: "impressions", axis: "right" }]}
    />
  );
}

const crawlConfig = {
  crawledPages: { label: "Crawled", color: "var(--chart-1)" },
  inIndex: { label: "In index", color: "var(--chart-3)" },
  crawlErrors: { label: "Crawl errors", color: "var(--o-kd-4)" },
  code4xx: { label: "4xx", color: "var(--o-kd-2)" },
  code5xx: { label: "5xx", color: "var(--o-kd-3)" },
} satisfies ChartConfig;

export function BingCrawlChart({
  data,
}: {
  data: Array<{
    date: string;
    crawledPages: number | null;
    inIndex: number | null;
    crawlErrors: number | null;
    code4xx: number | null;
    code5xx: number | null;
  }>;
}) {
  return (
    <DailyLineChart
      data={data}
      config={crawlConfig}
      label="Bingbot crawl per day"
      lines={[
        { key: "crawledPages" },
        { key: "inIndex" },
        { key: "crawlErrors", axis: "right" },
        { key: "code4xx", axis: "right" },
        { key: "code5xx", axis: "right" },
      ]}
    />
  );
}

const citationsConfig = {
  citations: { label: "Citations", color: "var(--chart-1)" },
  citedPages: { label: "Cited pages", color: "var(--chart-3)" },
} satisfies ChartConfig;

export function BingCitationsChart({
  data,
}: {
  data: Array<{ date: string; citations: number; citedPages: number | null }>;
}) {
  return (
    <DailyLineChart
      data={data}
      config={citationsConfig}
      label="AI citations per day"
      lines={[{ key: "citations" }, { key: "citedPages", axis: "right" }]}
    />
  );
}
