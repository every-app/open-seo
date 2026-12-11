import { useState } from "react";
import { TrashIcon } from "@phosphor-icons/react";

/**
 * Two-step remove for a row: the trash icon swaps to Cancel and Remove in
 * place, so a stray click destroys nothing and no dialog is needed.
 */
export function RemoveButton({
  label,
  confirmLabel = "Remove",
  pending,
  onConfirm,
}: {
  /** The trash button's accessible name, for example "Remove example.com". */
  label: string;
  confirmLabel?: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  const [confirming, setConfirming] = useState(false);

  if (confirming) {
    return (
      <span className="o-cx-confirm">
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm"
          onClick={() => setConfirming(false)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="o-btn o-btn-secondary o-btn-danger o-sm"
          // The confirm takes focus, so Enter confirms and Tab can back out.
          autoFocus
          disabled={pending}
          aria-label={label}
          onClick={() => {
            setConfirming(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="o-btn o-btn-quiet o-sm o-icon-btn"
      disabled={pending}
      aria-label={label}
      title={confirmLabel}
      onClick={() => setConfirming(true)}
    >
      <TrashIcon aria-hidden />
    </button>
  );
}
