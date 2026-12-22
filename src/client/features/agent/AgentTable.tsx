import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactNode,
} from "react";
import type { ExtraProps } from "react-markdown";
import { getDomain } from "tldts";
import { z } from "zod";
import { keys } from "remeda";
import { Legend, TrendLines } from "@/client/features/dashboard/TrendLines";
import {
  SeverityLabel,
  SEVERITIES,
  SEVERITY_META,
} from "@/client/features/audit/display";
import {
  Difficulty,
  INTENT_LABEL,
  IntentLabel,
  fmtInt,
  Favicon,
  RateBar,
} from "@/client/components/optic";
import { Delta } from "@/client/features/dashboard/parts";
import { Spark } from "@/client/features/wrapped/wrappedCharts";

type Element = NonNullable<ExtraProps["node"]>;
type Column = { name: string; max?: number };
const Columns = createContext(new WeakMap<Element, Column>());

function elements(node: Element) {
  return node.children.filter(
    (child): child is Element => child.type === "element",
  );
}

function plain(cell: Element) {
  const [child] = cell.children;
  return cell.children.length === 1 && child?.type === "text"
    ? child.value.trim()
    : "";
}

function count(text: string) {
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)
    ? Number(text.replaceAll(",", ""))
    : NaN;
}

const evenlySpaced = (points: number[]) =>
  points.every(
    (v, i) => i === 0 || v - points[i - 1] === points[1] - points[0],
  );

function trend(labels: string[], rows: Element[][], children: ReactNode) {
  if (
    labels[0]?.toLowerCase() !== "date" ||
    !labels.every(Boolean) ||
    labels.length < 2 ||
    labels.length > 3 ||
    rows.length < 3 ||
    rows.length > 31
  )
    return;
  const data = [];
  for (const row of rows) {
    const date = plain(row[0]);
    const values = row.slice(1).map((cell) => count(plain(cell)));
    if (
      !z.iso.date().safeParse(date).success ||
      !values.every(Number.isSafeInteger) ||
      (data.length && date <= data[data.length - 1].date)
    )
      return;
    data.push({ date, first: values[0], second: values[1] });
  }
  // TrendLines spaces samples evenly. Keep missing periods visible as a table.
  const dates = data.map(({ date }) => new Date(date));

  const monthly =
    dates.every((d) => d.getUTCDate() === dates[0].getUTCDate()) &&
    evenlySpaced(dates.map((d) => d.getUTCFullYear() * 12 + d.getUTCMonth()));
  if (!monthly && !evenlySpaced(dates.map((d) => d.getTime()))) return;
  const series = labels.slice(1).map((label, i) => ({
    key: i ? "second" : "first",
    label,
    color: i ? "var(--chart-2)" : "var(--chart-1)",
  }));
  return (
    <div className="agent-chart">
      <div className="o-area-dashboard">
        <Legend series={series} />
        <TrendLines
          sharedScale
          series={series}
          data={data}
          label={labels.slice(1).join(" and ")}
        />
      </div>
      <div className="o-sr">
        <table>{children}</table>
      </div>
    </div>
  );
}

export function AgentTable({
  node,
  children,
}: ComponentProps<"table"> & ExtraProps) {
  const columns = new WeakMap<Element, Column>();
  const [heading, ...rows] = node
    ? elements(node).flatMap(elements).map(elements)
    : [];
  // Match each GFM cell to its heading without replacing links or formatted text.
  const labels = heading?.map(plain) ?? [];
  if (rows.length && rows.every((row) => row.length === labels.length)) {
    const chart = trend(labels, rows, children);
    if (chart) return chart;
    labels.forEach((label, index) => {
      const name = label.toLowerCase();
      const column: Column = { name };
      if (/^(volume|clicks|citations|mentions)$/.test(name)) {
        const values = rows.map((row) => count(plain(row[index])));
        if (values.every(Number.isSafeInteger))
          column.max = Math.max(...values);
      }
      for (const row of rows) columns.set(row[index], column);
    });
  }
  return (
    <Columns.Provider value={columns}>
      <div className="agent-table">
        <div className="o-area-dashboard o-area-audit">
          <table>{children}</table>
        </div>
      </div>
    </Columns.Provider>
  );
}

function visual(value: string, column?: Column) {
  const name = column?.name;
  if (column?.max)
    return (
      <span className="agent-rate">
        <RateBar value={(100 * count(value)) / column.max} />
        <span className="agent-count" data-max={fmtInt(column.max)}>
          <span>{fmtInt(count(value))}</span>
        </span>
      </span>
    );
  if (name === "difficulty" && count(value) <= 100)
    return <Difficulty value={count(value)} />;
  if (name === "intent") {
    const intent = keys(INTENT_LABEL).find(
      (key) => key === value.toLowerCase(),
    );
    if (intent) return <IntentLabel intent={intent} />;
  }
  if (name === "severity") {
    const severity = SEVERITIES.find(
      (key) => SEVERITY_META[key].label.toLowerCase() === value.toLowerCase(),
    );
    if (severity) return <SeverityLabel severity={severity} />;
  }
  if (name === "domain" && /^[a-z0-9.-]+$/i.test(value)) {
    const domain = getDomain(value);
    if (domain)
      return (
        <span className="agent-domain">
          <Favicon domain={domain} />
          {value}
        </span>
      );
  }
  if (name === "rank") {
    const ranks = /^#([1-9]\d{0,4})\s*→\s*#([1-9]\d{0,4})$/.exec(value);
    if (ranks)
      return (
        <span className="agent-move">
          {value}
          <Delta
            change={Number(ranks[2]) - Number(ranks[1])}
            lowerIsBetter
            unit=""
          />
        </span>
      );
  }
  if (name === "change") {
    if (/^[+-]\d{1,8}(?:\.\d)?%$/.test(value) || /^0(?:\.0+)?%$/.test(value))
      return <Delta change={Number(value.slice(0, -1))} />;
    return;
  }
  if (name === "trend") {
    const values = value.split(/\s+/).map(count);
    if (
      values.length >= 3 &&
      values.length <= 24 &&
      values.every(Number.isSafeInteger)
    )
      return (
        <span
          className="agent-spark"
          role="img"
          aria-label={value}
          title={value}
        >
          <Spark values={values} />
        </span>
      );
  }
  const rate = /^\d{1,3}(?:\.\d+)?%$/.test(value)
    ? Number(value.slice(0, -1))
    : NaN;
  if (rate <= 100)
    return (
      <span className="agent-rate">
        <RateBar value={rate} />
        {value}
      </span>
    );
}

export function AgentCell({
  node,
  children,
  style,
}: ComponentProps<"td"> & ExtraProps) {
  const columns = useContext(Columns);
  const result =
    node && typeof children === "string"
      ? visual(children.trim(), columns.get(node))
      : null;
  return <td style={style}>{result ?? children}</td>;
}
