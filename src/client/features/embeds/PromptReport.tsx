import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Panel, PanelHead } from "@/client/components/optic";
import { TrackingOverview } from "../ai-visibility/TrackingOverview";

import {
  BrandedFilter,
  PromptFilters,
  PromptTable,
} from "../ai-visibility/PromptTable";
import { ResultLegend } from "../ai-visibility/marks";
import { aiDate } from "../ai-visibility/dates";
import { embedQuery } from "./embedQuery";
import { ReportState } from "./ReportState";

export function PromptReport({ token }: { token: string }) {
  const [search, setSearch] = useState("");
  const [branded, setBranded] = useState<BrandedFilter>(BrandedFilter.All);
  const { data, isError } = useQuery(embedQuery(token, "prompts", {}));
  if (!data?.prompts.length)
    return (
      <ReportState
        error={isError}
        empty={data ? "No tracked prompts yet" : undefined}
      />
    );
  return (
    <div className="o-area-ai-visibility">
      <div className="o-content">
        {data.lastRun && (
          <TrackingOverview
            trendOptions={(days) => embedQuery(token, "visibility", { days })}
            brand={data.brand ?? "Your brand"}
            collecting={data.collecting}
            share={data.share}
          />
        )}
        <Panel className="o-results av-view">
          <PanelHead
            title="Tracked prompts"
            count={data.prompts.length}
            actions={
              data.lastRun && (
                <span className="o-hint">
                  Latest run {aiDate(data.lastRun)}
                </span>
              )
            }
          />
          <div className="av-toolbar">
            <PromptFilters
              search={search}
              onSearch={setSearch}
              branded={branded}
              onBranded={setBranded}
            />
          </div>
          <PromptTable
            prompts={data.prompts}
            topics={data.topics}
            engines={data.engines}
            rows={data.rows}
            metricRows={data.previousMetricRows ?? data.rows}
            search={search}
            branded={branded}
            metricsLoading={false}
            loading={false}
            onClearFilters={() => {
              setBranded(BrandedFilter.All);
              setSearch("");
            }}
          />
          <footer className="o-res-foot">
            <ResultLegend />
          </footer>
        </Panel>
      </div>
    </div>
  );
}
