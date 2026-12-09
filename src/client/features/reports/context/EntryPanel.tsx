import { useState, type ComponentType, type ReactNode } from "react";
import { PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import {
  Panel,
  PanelHead,
  SectionMessage,
  Spinner,
} from "@/client/components/optic";
import { RemoveButton } from "./RemoveButton";

/**
 * A panel of context entries with the same add, edit and remove interaction
 * for competitors and key pages. An entry being edited opens in place, as a
 * form inset in the row; removing asks once, in the row.
 */
export function EntryPanel<T>({
  anchor,
  title,
  addLabel,
  emptyIcon,
  emptyTitle,
  emptyText,
  items,
  getId,
  getLabel,
  renderItem,
  renderForm,
  onRemove,
  pending,
}: {
  anchor: string;
  title: string;
  addLabel: string;
  emptyIcon: ComponentType<{ "aria-hidden"?: boolean }>;
  emptyTitle: string;
  emptyText: string;
  items: T[];
  getId: (item: T) => string;
  getLabel: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  renderForm: (item: T | undefined, close: () => void) => ReactNode;
  onRemove: (item: T) => void;
  pending: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const close = () => setEditing(null);
  const titleId = `${anchor}-title`;

  return (
    <Panel className="o-cx-panel" labelledBy={titleId}>
      <div id={anchor} className="o-cx-anchor" />
      <PanelHead
        id={titleId}
        title={title}
        count={items.length > 0 ? items.length : null}
        actions={
          <button
            type="button"
            className="o-btn o-btn-secondary o-sm"
            disabled={pending || editing === "add"}
            onClick={() => setEditing("add")}
          >
            <PlusIcon aria-hidden />
            {addLabel}
          </button>
        }
      />
      {editing === "add" ? (
        <div className="o-cx-adding">{renderForm(undefined, close)}</div>
      ) : null}
      {items.length === 0 ? (
        editing === "add" ? null : (
          <SectionMessage compact icon={emptyIcon} title={emptyTitle} divider>
            {emptyText}
          </SectionMessage>
        )
      ) : (
        <ul className="o-cx-rows">
          {items.map((item) => {
            const id = getId(item);
            const label = getLabel(item);
            return editing === id ? (
              <li key={id} className="o-cx-row o-cx-editing">
                {renderForm(item, close)}
              </li>
            ) : (
              <li key={id} className="o-cx-row">
                {renderItem(item)}
                <span className="o-cx-acts">
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm o-icon-btn"
                    disabled={pending}
                    aria-label={`Edit ${label}`}
                    title="Edit"
                    onClick={() => setEditing(id)}
                  >
                    <PencilSimpleIcon aria-hidden />
                  </button>
                  <RemoveButton
                    label={`Remove ${label}`}
                    pending={pending}
                    onConfirm={() => onRemove(item)}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** Save and Cancel for an inline entry form. */
export function FormActions({
  pending,
  disabled,
  onCancel,
}: {
  pending: boolean;
  disabled: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="o-cx-form-acts">
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm"
        disabled={pending}
        onClick={onCancel}
      >
        Cancel
      </button>
      <button
        type="submit"
        className="o-btn o-btn-primary o-sm"
        disabled={pending || disabled}
      >
        {pending ? <Spinner size="xs" /> : null}
        Save
      </button>
    </div>
  );
}
