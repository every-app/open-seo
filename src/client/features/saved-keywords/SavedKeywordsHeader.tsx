import { useState } from "react";
import { ArrowClockwiseIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { fmtInt, Spinner } from "@/client/components/optic";

/**
 * The page's own actions: bring in a list, or refresh every keyword's numbers
 * (paid, so it asks first).
 */
export function SavedKeywordsHeadActions({
  total,
  refreshing,
  onImport,
  onRefreshMetrics,
}: {
  /** Every saved keyword in the project; null while it loads. */
  total: number | null;
  refreshing: boolean;
  onImport: () => void;
  onRefreshMetrics: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm"
        onClick={onImport}
      >
        <UploadSimpleIcon aria-hidden />
        Import
      </button>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm"
        title={
          refreshing
            ? "Updating stats…"
            : "Fetch new volume, difficulty and CPC for every saved keyword"
        }
        // Busy, not disabled: the spinner stays at full strength.
        aria-busy={refreshing}
        disabled={total === null}
        onClick={() => {
          if (!refreshing) setConfirming(true);
        }}
      >
        {refreshing ? (
          <Spinner size="xs" />
        ) : (
          <ArrowClockwiseIcon aria-hidden />
        )}
        Update stats
      </button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent
          className="o-area-saved-keywords o-sk-dialog gap-0 p-0 sm:max-w-md"
          showCloseButton={false}
        >
          <div className="o-sk-dialog-head">
            <DialogTitle className="o-sk-dialog-title">
              Update stats for {fmtInt(total ?? 0)}{" "}
              {total === 1 ? "keyword" : "keywords"}?
            </DialogTitle>
            <DialogDescription className="o-dialog-body">
              Volume, difficulty and CPC are fetched again for every saved
              keyword in this project, including any the filters hide. Each
              keyword uses credits.
            </DialogDescription>
          </div>
          <div className="o-dialog-actions o-sk-dialog-foot">
            <button
              type="button"
              className="o-btn o-btn-quiet"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="o-btn o-btn-primary"
              onClick={() => {
                setConfirming(false);
                onRefreshMetrics();
              }}
            >
              Update stats
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
