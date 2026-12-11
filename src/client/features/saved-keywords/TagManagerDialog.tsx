import { useEffect, useId, useRef, useState } from "react";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { fmtInt, Spinner } from "@/client/components/optic";
import {
  resolveTagColor,
  TAG_COLOR_KEYS,
  type TagColorKey,
} from "@/shared/tag-colors";
import type { SavedKeywordTagSummary } from "@/types/keywords";
import { TagDot } from "./TagChip";

type TagUpdate = { name?: string; color?: TagColorKey | null };

/** Rename, recolor or delete the project's tags, one at a time. */
export function TagManagerDialog({
  tags,
  busyTagIds,
  onUpdateTag,
  onDeleteTag,
  onClose,
}: {
  tags: SavedKeywordTagSummary[];
  busyTagIds: Set<string>;
  onUpdateTag: (input: TagUpdate & { tagId: string }) => void;
  onDeleteTag: (tagId: string) => void;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="o-area-saved-keywords o-sk-dialog o-sk-dialog-top gap-0 p-0 sm:max-w-md"
        showCloseButton={false}
      >
        <div className="o-sk-dialog-head">
          <DialogTitle className="o-sk-dialog-title">Manage tags</DialogTitle>
        </div>
        <ul className="o-sk-list o-sk-manage-list">
          {tags.map((tag) => {
            const editing = editingId === tag.id;
            const busy = busyTagIds.has(tag.id);
            return (
              <li key={tag.id} data-editing={editing ? "" : undefined}>
                <div className="o-sk-list-row">
                  <TagDot tag={tag} />
                  <span className="o-sk-list-name">{tag.name}</span>
                  {busy ? <Spinner size="xs" label="Saving tag" /> : null}
                  <span className="o-sk-list-n">
                    {fmtInt(tag.keywordCount)}
                  </span>
                  <button
                    type="button"
                    className="o-btn o-btn-quiet o-sm o-icon-btn"
                    aria-label={`Edit ${tag.name}`}
                    aria-expanded={editing}
                    onClick={() => setEditingId(editing ? null : tag.id)}
                  >
                    <PencilSimpleIcon aria-hidden />
                  </button>
                </div>
                {editing ? (
                  <TagEditor
                    tag={tag}
                    busy={busy}
                    onSave={(update) => {
                      onUpdateTag({ tagId: tag.id, ...update });
                      setEditingId(null);
                    }}
                    onDelete={() => {
                      onDeleteTag(tag.id);
                      setEditingId(null);
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="o-dialog-actions o-sk-dialog-foot">
          <button
            type="button"
            className="o-btn o-btn-secondary"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TagEditor({
  tag,
  busy,
  onSave,
  onDelete,
  onCancel,
}: {
  tag: SavedKeywordTagSummary;
  busy: boolean;
  onSave: (update: TagUpdate) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(tag.name);
  const currentColor = resolveTagColor(tag);
  const [color, setColor] = useState<TagColorKey>(currentColor);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  // The editor opens under its row; bring all of it into the list's view.
  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "nearest" });
  }, [confirmingDelete]);
  const nameChanged = name.trim() !== tag.name && name.trim().length > 0;
  const colorChanged = color !== currentColor;
  const canSave = (nameChanged || colorChanged) && !busy;
  const save = () =>
    onSave({
      name: nameChanged ? name.trim() : undefined,
      color: colorChanged ? color : undefined,
    });

  return (
    <div ref={boxRef} className="o-sk-edit">
      <label className="o-sk-label" htmlFor={nameId}>
        Name
      </label>
      <span className="o-field">
        <input
          id={nameId}
          value={name}
          maxLength={64}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && canSave) save();
          }}
        />
      </span>
      <span className="o-sk-label">Color</span>
      <div className="o-sk-swatches" role="radiogroup" aria-label="Tag color">
        {TAG_COLOR_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={color === key}
            aria-label={key}
            data-tag={key}
            className="o-sk-swatch"
            onClick={() => setColor(key)}
          />
        ))}
      </div>
      {confirmingDelete ? (
        <div className="o-sk-confirm" role="alert">
          <p>
            Delete “{tag.name}”? It comes off{" "}
            {tag.keywordCount === 1
              ? "1 keyword, which stays saved."
              : `${fmtInt(tag.keywordCount)} keywords, which stay saved.`}
          </p>
          <div className="o-sk-edit-foot">
            <span className="o-grow" />
            <button
              type="button"
              className="o-btn o-btn-quiet o-sm"
              onClick={() => setConfirmingDelete(false)}
            >
              Keep
            </button>
            <button
              type="button"
              className="o-btn o-sm o-btn-destroy"
              disabled={busy}
              onClick={onDelete}
            >
              Delete tag
            </button>
          </div>
        </div>
      ) : (
        <div className="o-sk-edit-foot">
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm o-btn-danger"
            disabled={busy}
            onClick={() => setConfirmingDelete(true)}
          >
            <TrashIcon aria-hidden />
            Delete
          </button>
          <span className="o-grow" />
          <button
            type="button"
            className="o-btn o-btn-quiet o-sm"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary o-sm"
            disabled={!canSave}
            onClick={save}
          >
            Save
          </button>
        </div>
      )}
    </div>
  );
}
