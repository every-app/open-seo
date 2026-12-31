import { Spinner } from "@/client/components/optic";

/**
 * Space under a long form for its save bar. It opens while there are unsaved
 * edits, so the bar is always in reach and never covers a field, and takes no
 * room otherwise. The same dock and bar as the selection dock.
 */
export function SaveDock({
  count,
  invalid,
  pending,
  onSave,
  onDiscard,
}: {
  /** Fields with unsaved edits. */
  count: number;
  invalid: boolean;
  pending: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const open = count > 0 || pending;
  return (
    <div className="o-dock" data-selecting={open ? "" : undefined}>
      <div
        className="o-selbar o-lens o-cx-savebar"
        data-off={open ? undefined : ""}
        role="toolbar"
        aria-label="Unsaved changes"
        aria-hidden={open ? undefined : true}
      >
        <span className="o-count" aria-live="polite">
          <i className="o-cx-dot" aria-hidden />
          <span>
            {pending ? (
              "Saving"
            ) : (
              <>
                <b>{count}</b> unsaved {count === 1 ? "change" : "changes"}
              </>
            )}
          </span>
        </span>
        <span className="o-bar-sep" aria-hidden />
        <button
          type="button"
          className="o-btn o-btn-quiet"
          disabled={pending}
          tabIndex={open ? undefined : -1}
          onClick={onDiscard}
        >
          Discard
        </button>
        <button
          type="button"
          className="o-btn o-btn-primary"
          disabled={pending || invalid}
          tabIndex={open ? undefined : -1}
          title="Save changes (⌘S)"
          onClick={onSave}
        >
          {pending ? <Spinner size="xs" /> : null}
          Save changes
        </button>
      </div>
    </div>
  );
}
