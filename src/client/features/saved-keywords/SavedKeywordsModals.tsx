import { WarningIcon } from "@phosphor-icons/react";
import { ConfirmAction, fmtInt } from "@/client/components/optic";

/** Confirms deleting the selected keywords; a failure shows inside it. */
export function DeleteSavedKeywordsModal({
  selectedCount,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  selectedCount: number;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const noun = selectedCount === 1 ? "keyword" : "keywords";
  return (
    <ConfirmAction
      title={`Delete ${fmtInt(selectedCount)} ${noun}?`}
      confirmLabel={`Delete ${fmtInt(selectedCount)} ${noun}`}
      pending={isPending}
      onClose={onClose}
      onConfirm={onConfirm}
      extra={
        error ? (
          <div className="o-error-strip" role="alert">
            <WarningIcon aria-hidden />
            <span>{error}</span>
          </div>
        ) : null
      }
    >
      {selectedCount === 1 ? "It leaves" : "They leave"} this project’s saved
      keywords, along with {selectedCount === 1 ? "its" : "their"} tags. You can
      save {selectedCount === 1 ? "it" : "them"} again from Keyword Research.
    </ConfirmAction>
  );
}
