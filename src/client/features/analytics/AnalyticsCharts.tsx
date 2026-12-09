import type { ChartConfig } from "@/client/components/ui/chart";
import { DailyLineChart } from "@/client/features/bing/BingCharts";

// Distinct hues for up to ten series (events, assistants), from Optic's
// chart, difficulty and intent colours.
const PALETTE = [
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--o-intent-navigational)",
  "var(--o-kd-4)",
  "var(--o-intent-informational)",
  "var(--o-kd-1)",
  "var(--chart-2)",
  "var(--o-ink-3)",
  "var(--o-kd-2)",
];

/**
 * A daily line chart, one line per series. `series` maps each data key to its
 * label; keys must be safe CSS identifiers (they name color variables).
 */
export function DailyChart({
  data,
  series,
  label,
  className,
}: {
  data: Array<Record<string, unknown>>;
  series: Array<{ key: string; label: string }>;
  label: string;
  className?: string;
}) {
  const config: ChartConfig = Object.fromEntries(
    series.map((item, index) => [
      item.key,
      { label: item.label, color: PALETTE[index % PALETTE.length] },
    ]),
  );
  return (
    <DailyLineChart
      data={data}
      config={config}
      label={label}
      className={className}
      lines={series.map((item) => ({ key: item.key }))}
    />
  );
}
