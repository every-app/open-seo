import { Fragment, useMemo } from "react";
import { CopyIcon, DownloadSimpleIcon } from "@phosphor-icons/react";
import { reverse } from "remeda";
import { toast } from "sonner";
import { buildCsv, type CsvValue } from "@/client/lib/csv";
import { formatExportTimestamp } from "@/client/lib/db-timestamp";
import { exportRows } from "@/client/lib/exportRows";
import { captureClientEvent } from "@/client/lib/posthog";
import type { RankKeywordHistoryPoint } from "@/serverFunctions/rank-tracking";
import { csvChange } from "../RankTrackingTableParts";
import { MoveBadge } from "./cells";
import { useMoreBelow } from "./useMoreBelow";
import { deviceLabel, longDate, movement, type Device } from "./positions";
import { copyText } from "@/client/lib/clipboard";

export type HistoryRow = {
  device: Device;
  checkedAt: string;
  position: number | null;
  previousPosition: number | null;
  /** The device's first check in range: nothing to compare with. */
  first: boolean;
};

const HISTORY_HEADERS = [
  "Date (UTC)",
  "Device",
  "Position",
  "Change vs previous",
];

/** One row per check (newest first) with the previous check's position on the same device. */
export function buildHistoryRows(
  points: RankKeywordHistoryPoint[],
): HistoryRow[] {
  const previous = new Map<Device, number | null>();
  const rows: HistoryRow[] = [];
  // Points come oldest first; walk forward to carry the prior position.
  for (const point of points) {
    rows.push({
      device: point.device,
      checkedAt: point.checkedAt,
      position: point.position,
      previousPosition: previous.get(point.device) ?? null,
      first: !previous.has(point.device),
    });
    previous.set(point.device, point.position);
  }
  return reverse(rows);
}

function exportRow(row: HistoryRow): CsvValue[] {
  return [
    formatExportTimestamp(row.checkedAt),
    deviceLabel(row.device),
    row.position ?? "",
    csvChange(row.position, row.previousPosition),
  ];
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Every check of one keyword, newest first, each device side by side. */
export function CheckList({
  rows: historyRows,
  devices,
  depth,
  keyword,
}: {
  rows: HistoryRow[];
  devices: Device[];
  depth: number;
  keyword: string;
}) {
  // One line per check, with each device side by side.
  const checks = useMemo(() => {
    const byDate = new Map<
      string,
      { checkedAt: string } & Partial<Record<Device, HistoryRow>>
    >();
    for (const r of historyRows) {
      const check = byDate.get(r.checkedAt) ?? { checkedAt: r.checkedAt };
      check[r.device] = r;
      byDate.set(r.checkedAt, check);
    }
    return [...byDate.values()];
  }, [historyRows]);
  const copy = () => {
    void copyText(buildCsv(HISTORY_HEADERS, historyRows.map(exportRow)));
    toast.success("Copied to clipboard");
    captureClientEvent("rank_tracking:keyword_trend_copy");
  };
  const download = () => {
    void exportRows({
      format: "csv",
      feature: "rank_tracking_keyword_trend",
      headers: HISTORY_HEADERS,
      rows: historyRows.map(exportRow),
      filename: `rank-history-${slugify(keyword)}`,
    });
    captureClientEvent("rank_tracking:keyword_trend_export");
  };
  const rows = historyRows;
  // Fade the last row only when there are more below it.
  const { ref: scrollRef, more } = useMoreBelow<HTMLDivElement>(checks.length);
  return rows.length > 0 ? (
    <section className="rt-history-list">
      <div className="o-sub-head">
        <h3 className="o-sub-title">
          Every check<span className="o-hint">{checks.length}</span>
        </h3>
        <div className="rt-history-actions">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            onClick={copy}
          >
            <CopyIcon aria-hidden />
            Copy
          </button>
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            onClick={download}
          >
            <DownloadSimpleIcon aria-hidden />
            Download CSV
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="rt-history-scroll"
        data-more={more ? "" : undefined}
      >
        <table>
          <thead>
            <tr>
              <th>Date</th>
              {devices.map((device) => (
                <Fragment key={device}>
                  <th className="rt-num">
                    {devices.length > 1 ? deviceLabel(device) : "Position"}
                  </th>
                  <th className="rt-num rt-chg">Change</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.checkedAt}>
                <td>{longDate(check.checkedAt)}</td>
                {devices.map((device) => {
                  const r = check[device];
                  return (
                    <Fragment key={device}>
                      <td className="rt-num">
                        {!r ? (
                          <span className="o-nil">–</span>
                        ) : r.position === null ? (
                          <span
                            className="rt-pos-note"
                            title="Not ranking, or incomplete results"
                          >
                            Not in top {depth}
                          </span>
                        ) : (
                          r.position
                        )}
                      </td>
                      <td className="rt-num rt-chg">
                        {!r || r.first ? null : (
                          <MoveBadge
                            move={movement({
                              position: r.position,
                              previousPosition: r.previousPosition,
                              rankingUrl: null,
                              serpFeatures: [],
                              checkedAt: r.checkedAt,
                            })}
                          />
                        )}
                      </td>
                    </Fragment>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  ) : null;
}
