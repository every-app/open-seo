import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Panel, PanelHead, Pager, Seg } from "@/client/components/optic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { OverviewPanel } from "../rank-tracking/optic/OverviewPanel";
import { KeywordTable } from "../rank-tracking/optic/KeywordTable";
import { useKeywordRows } from "../rank-tracking/optic/useKeywordRows";
import {
  COMPARE_LABEL,
  defaultComparePeriod,
  marketLabel,
  type Device,
} from "../rank-tracking/optic/positions";

import type { RankReportConfig } from "@/types/schemas/rank-tracking";
import type { RankTrackingDetailSearch } from "@/types/schemas/rank-tracking-search";
import { embedQuery, embedMoney } from "./embedQuery";
import { ReportState } from "./ReportState";

export function RankReport({ token }: { token: string }) {
  const list = useQuery(embedQuery(token, "trackers", {}));
  const [id, setId] = useState<string>();
  const config = list.data?.find((item) => item.id === id) ?? list.data?.[0];
  if (!list.data || !config)
    return (
      <ReportState
        rows={20}
        error={list.isError}
        empty={list.data ? "No rank trackers yet" : undefined}
      />
    );
  const items = list.data.map((item) => ({
    value: item.id,
    label: [
      item.domain,
      marketLabel(item),
      item.languageCode.toUpperCase(),
    ].join(" · "),
  }));
  return (
    <div className="o-area-rank-tracking o-content">
      <RankResults
        key={config.id}
        token={token}
        config={config}
        picker={
          items.length > 1 && (
            <Select
              items={items}
              value={config.id}
              onValueChange={(value) => value && setId(value)}
            >
              <SelectTrigger aria-label="Rank tracker" className="max-w-full">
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
          )
        }
      />
    </div>
  );
}
function RankResults({
  token,
  config,
  picker,
}: {
  picker: React.ReactNode;
  token: string;
  config: RankReportConfig & { scheduledCheckQueued: boolean };
}) {
  const [device, setDevice] = useState<Device>(
    config.devices === "mobile" ? "mobile" : "desktop",
  );
  const [search, setSearch] = useState<RankTrackingDetailSearch>({});
  const configId = config.id;
  const comparePeriod = defaultComparePeriod(config.scheduleInterval);
  const since = COMPARE_LABEL[comparePeriod];
  const positions = useQuery(
    embedQuery(token, "positions", { configId, comparePeriod }),
  );
  const trendOptions = (sinceDays: number) =>
    embedQuery(token, "distribution", { configId, device, sinceDays });
  const history = useQuery(trendOptions(730));
  const rows = positions.data;
  const view = useKeywordRows({
    allRows: rows ?? [],
    device,
    money: embedMoney,
    search,
    onSearchChange: (update) => setSearch({ ...search, ...update }),
  });
  if (!rows?.length)
    return (
      <>
        {picker}
        <ReportState
          rows={20}
          error={positions.isError}
          empty={rows ? "No tracked keywords yet" : undefined}
        />
      </>
    );
  return (
    <>
      {(picker || config.devices === "both") && (
        <div className="flex flex-wrap items-center gap-3">
          {picker}
          {config.devices === "both" && (
            <Seg
              label="Device"
              value={device}
              onChange={setDevice}
              options={[
                { value: "desktop", label: "Desktop" },
                { value: "mobile", label: "Mobile" },
              ]}
            />
          )}
        </div>
      )}
      <OverviewPanel
        config={config}
        rows={rows}
        device={device}
        since={since}
        trendOptions={trendOptions}
        hasHistory={(history.data?.length ?? 0) > 1}
        queued={config.scheduledCheckQueued}
      />
      <Panel className="o-results rt-keywords">
        <PanelHead title="Keywords" count={rows.length} />
        <KeywordTable
          config={config}
          money={embedMoney}
          rows={view.pageRows}
          device={device}
          since={since}
          sort={view.sort}
          onSort={view.onSort}
        />
        {rows.length > view.pageSize && (
          <footer className="o-res-foot">
            <Pager
              page={view.page}
              onPage={view.setPage}
              pageCount={Math.ceil(rows.length / view.pageSize)}
            />
          </footer>
        )}
      </Panel>
    </>
  );
}
