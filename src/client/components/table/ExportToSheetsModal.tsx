import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { CheckIcon, ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Btn, GlassDialog } from "@/client/components/optic";
import {
  closeExportToSheetsModal,
  openGoogleSheetsTab,
  useExportToSheetsModalState,
} from "@/client/lib/exportToSheets";

export function ExportToSheetsModal() {
  const state = useExportToSheetsModalState();
  // Close any stale modal when the user navigates away mid-flow. Deps must
  // be `[pathname]` only — adding `isOpen` would close the modal the instant
  // it opens (the effect would fire on the open->true transition).
  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    closeExportToSheetsModal();
  }, [pathname]);

  if (!state.isOpen) return null;

  const { rowCount } = state;

  // oxlint-disable-next-line unicorn/consistent-function-scoping -- existing nested helper
  const handleOpenSheet = () => {
    openGoogleSheetsTab();
    closeExportToSheetsModal();
  };

  return (
    <GlassDialog
      closeButton
      className="[--o-dialog-title-h:32px]"
      onClose={closeExportToSheetsModal}
      title={
        <span className="flex items-center gap-2">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
            <CheckIcon className="size-4" aria-hidden />
          </span>
          Copied {rowCount} row{rowCount === 1 ? "" : "s"} to your clipboard
        </span>
      }
      description="Open a new Google Sheet and paste to fill it."
      actions={
        <Btn variant="primary" onClick={handleOpenSheet}>
          Open new Google Sheet
          <ArrowSquareOutIcon aria-hidden />
        </Btn>
      }
    />
  );
}
