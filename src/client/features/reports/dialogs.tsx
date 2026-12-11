import { useId } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CopyIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { ConfirmAction, Switch } from "@/client/components/optic";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { formatRelativeTime } from "@/client/lib/relative-time";
import {
  shareReport,
  unshareReport,
  type ReportListItem,
} from "@/serverFunctions/reports";
import { sharePath } from "@/shared/report-share";
import { reportQueryKey, reportsQueryKey } from "./shared";
import { copyText } from "@/client/lib/clipboard";

/** Reports have no version history and no undo, so deletes are confirmed by name. */
export function DeleteReportDialog({
  title,
  pending,
  onClose,
  onConfirm,
}: {
  title: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmAction
      title={`Delete “${title}”?`}
      confirmLabel="Delete report"
      pending={pending}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      The report and any public link to it are gone for good. This cannot be
      undone.
    </ConfirmAction>
  );
}

/**
 * The public-link toggle. The link is built from the browser's own origin, so
 * the same report shares correctly from app.openseo.so and from a self-hosted
 * hostname without the server knowing either.
 */
export function ShareReportDialog({
  report,
  onClose,
}: {
  report: Pick<
    ReportListItem,
    "id" | "projectId" | "title" | "shareToken" | "sharedAt"
  >;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const id = useId();
  const { projectId, id: reportId } = report;
  // Share and unshare in one mutation, keyed by the state the toggle is moving
  // to. The response goes straight into the report query so the link shows
  // without waiting for a refetch; the list is invalidated because its rows
  // carry the same metadata.
  const mutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (shared: boolean) =>
      shared
        ? shareReport({ data: { projectId, reportId } })
        : unshareReport({ data: { projectId, reportId } }),
    onSuccess: (result) => {
      // No client event: the service captures report:shared and
      // report:unshared server-side, and a second one would double the count.
      queryClient.setQueryData(
        reportQueryKey(projectId, reportId),
        (previous: ReportListItem | undefined) =>
          previous ? { ...previous, ...result } : previous,
      );
      void queryClient.invalidateQueries({
        queryKey: reportsQueryKey(projectId),
      });
    },
  });
  const shared = Boolean(report.shareToken);
  const url = report.shareToken
    ? `${window.location.origin}${sharePath(report.shareToken)}`
    : "";

  const copy = async () => {
    try {
      await copyText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="o-area-reports-pop gap-5 p-6 sm:max-w-lg"
        showCloseButton={false}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <DialogTitle className="o-rp-dlg-title">Share report</DialogTitle>
          <DialogDescription className="o-dialog-body truncate">
            {report.title}
          </DialogDescription>
        </div>

        <div className="o-rp-share">
          <div className="o-toggle-row">
            <span>
              <b id={`${id}-label`}>Public link</b>
              <small id={`${id}-help`}>
                {shared
                  ? "Anyone with the link can read it. No sign-in needed."
                  : "Only members of your organization can open it. A link that was open can keep loading for up to a minute."}
              </small>
            </span>
            {/* The toggle follows the click while the request is in flight;
                a switch that sits in its old position reads as broken. */}
            <Switch
              id={id}
              aria-labelledby={`${id}-label`}
              aria-describedby={`${id}-help`}
              checked={mutation.isPending ? mutation.variables : shared}
              disabled={mutation.isPending}
              onCheckedChange={(checked) => mutation.mutate(checked)}
            />
          </div>

          {shared ? (
            <div className="o-rp-share-link">
              <div className="o-rp-share-row">
                <div className="o-field">
                  <input
                    readOnly
                    value={url}
                    aria-label="Share link"
                    onFocus={(event) => event.target.select()}
                  />
                </div>
                <a
                  className="o-btn o-btn-secondary o-icon-btn"
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open link"
                  title="Open link"
                >
                  <ArrowSquareOutIcon aria-hidden />
                </a>
                <button
                  type="button"
                  className="o-btn o-btn-primary"
                  onClick={() => void copy()}
                >
                  <CopyIcon aria-hidden />
                  Copy link
                </button>
              </div>
              <p className="o-rp-share-note">
                Shows the latest saved version. Hidden from search engines.
                {report.sharedAt
                  ? ` Link created ${formatRelativeTime(report.sharedAt)}.`
                  : ""}
              </p>
            </div>
          ) : null}
        </div>

        {/* In place rather than a toast: the message belongs next to the
            toggle that would not move. */}
        {mutation.isError ? (
          <p className="o-rp-error" role="alert">
            {getStandardErrorMessage(
              mutation.error,
              "Failed to update sharing",
            )}
          </p>
        ) : null}

        <div className="o-dialog-actions">
          <button type="button" className="o-btn o-btn-quiet" onClick={onClose}>
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
