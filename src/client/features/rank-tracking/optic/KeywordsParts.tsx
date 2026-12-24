import { useReadOnly } from "@/client/features/team/readOnly";
import { ExportMenu, SelectionDock } from "@/client/components/optic";
import type { RankTrackingRow } from "@/types/schemas/rank-tracking";
import { useState } from "react";
import {
  ArrowClockwiseIcon,
  DotsThreeIcon,
  TrashIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { Spinner } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { RefreshStatsDialog } from "./dialogs";

const GHOST_WIDTHS = [52, 40, 64, 36, 58, 46, 60, 42];

export function MoreMenu({
  onRefreshMetrics,
  refreshing,
  keywordCount,
}: {
  onRefreshMetrics: () => void;
  refreshing: boolean;
  keywordCount: number;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm o-icon-btn"
              aria-label="More actions"
              title="More actions"
            />
          }
        >
          <DotsThreeIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="o-area-rank-tracking w-72 p-1.5"
        >
          <DropdownMenuItem
            disabled={refreshing}
            onClick={() => setConfirming(true)}
            className="items-start py-2"
          >
            {refreshing ? (
              <Spinner size="xs" />
            ) : (
              <ArrowClockwiseIcon aria-hidden />
            )}
            <span className="rt-menu-text">
              <span>
                {refreshing
                  ? "Updating keyword stats…"
                  : "Update keyword stats"}
              </span>
              <small>Volume, difficulty and CPC. Not positions.</small>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RefreshStatsDialog
        open={confirming}
        keywordCount={keywordCount}
        onConfirm={() => {
          setConfirming(false);
          onRefreshMetrics();
        }}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

export function TableSkeleton() {
  return (
    <div className="o-tbl o-skeleton rt-skeleton" aria-busy>
      {GHOST_WIDTHS.map((width, index) => (
        <div key={index} className="o-row">
          <span className="o-cell o-cb">
            <span className="o-ghost" style={{ width: 16, height: 16 }} />
          </span>
          <span className="o-cell">
            <span className="o-ghost" style={{ width: `${width}%` }} />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 28, marginLeft: "auto" }}
            />
          </span>
          <span className="o-cell">
            <span
              className="o-ghost"
              style={{ width: 24, marginLeft: "auto" }}
            />
          </span>
          <span className="o-cell rt-sk-wide">
            <span className="o-ghost" style={{ width: `${width + 10}%` }} />
          </span>
          <span className="o-cell rt-sk-wide">
            <span
              className="o-ghost"
              style={{ width: 40, marginLeft: "auto" }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

export function RefetchErrorStrip({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="o-error-strip" role="alert">
      <WarningIcon aria-hidden />
      <span>{message}</span>
      <button
        type="button"
        className="o-btn o-btn-secondary o-sm"
        disabled={retrying}
        onClick={onRetry}
      >
        {retrying ? <Spinner size="xs" /> : null}
        Try again
      </button>
    </div>
  );
}

/** The selection bar for the keyword table: export or stop tracking the rows picked. */
export function KeywordDock({
  rows,
  selectedRows,
  onSelect,
  onExport,
  onRemove,
}: {
  rows: RankTrackingRow[];
  selectedRows: RankTrackingRow[];
  onSelect: (next: Set<string>) => void;
  onExport: (format: "csv" | "sheets") => void;
  onRemove: () => void;
}) {
  const readOnly = useReadOnly();
  const count = selectedRows.length;
  return (
    <SelectionDock
      count={count}
      total={rows.length}
      noun={{ one: "keyword selected", many: "keywords selected" }}
      onSelectAll={() =>
        onSelect(new Set(rows.map((row) => row.trackingKeywordId)))
      }
      onClear={() => onSelect(new Set())}
    >
      <ExportMenu
        trigger="dock"
        label={`Export ${count} selected ${count === 1 ? "keyword" : "keywords"}`}
        formats={["csv", "sheets"]}
        onExport={(format) => {
          if (format !== "excel") onExport(format);
        }}
      />
      {!readOnly && (
        <button
          type="button"
          className="o-btn o-btn-quiet rt-danger-quiet"
          onClick={onRemove}
        >
          <TrashIcon aria-hidden />
          <span className="o-t">Remove</span>
        </button>
      )}
    </SelectionDock>
  );
}
