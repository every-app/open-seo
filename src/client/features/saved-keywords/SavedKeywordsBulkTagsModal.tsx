import { useMemo, useState } from "react";
import { PlusIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/client/components/ui/dialog";
import { Checkbox, fmtInt, Spinner } from "@/client/components/optic";
import type { SavedKeywordRow, SavedKeywordTagSummary } from "@/types/keywords";
import { TagDot } from "./TagChip";

type Coverage = "all" | "some" | "none";
type Change = "add" | "remove";

/**
 * Clicking a tag steps it through the states it can reach: a tag on none of
 * the keywords can be added, one on all of them removed, and one on some of
 * them added to the rest or removed from all.
 */
function nextChange(coverage: Coverage, change: Change | undefined) {
  if (coverage === "none") return change ? undefined : "add";
  if (coverage === "all") return change ? undefined : "remove";
  if (!change) return "add";
  return change === "add" ? "remove" : undefined;
}

function plural(count: number, noun: string) {
  return `${fmtInt(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Tags for the selected keywords, Gmail-label style: each tag shows whether
 * it is on all, some or none of them, and a click changes that.
 */
export function SavedKeywordsBulkTagsModal({
  availableTags,
  selectedRows,
  isPending,
  onClose,
  onApply,
}: {
  availableTags: SavedKeywordTagSummary[];
  selectedRows: SavedKeywordRow[];
  isPending: boolean;
  onClose: () => void;
  onApply: (input: { addTags?: string[]; removeTagIds?: string[] }) => void;
}) {
  const [query, setQuery] = useState("");
  const [changes, setChanges] = useState<Map<string, Change>>(new Map());
  const [newNames, setNewNames] = useState<string[]>([]);
  const selectedCount = selectedRows.length;

  const coverage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of selectedRows)
      for (const tag of row.tags)
        counts.set(tag.id, (counts.get(tag.id) ?? 0) + 1);
    return (tagId: string): Coverage => {
      const count = counts.get(tagId) ?? 0;
      return count === 0 ? "none" : count === selectedCount ? "all" : "some";
    };
  }, [selectedRows, selectedCount]);

  const trimmed = query.trim();
  const needle = trimmed.toLocaleLowerCase();
  const visible = needle
    ? availableTags.filter((tag) => tag.normalizedName.includes(needle))
    : availableTags;
  const canCreate =
    needle.length > 0 &&
    !availableTags.some((tag) => tag.normalizedName === needle) &&
    !newNames.some((name) => name.toLocaleLowerCase() === needle);

  const toggle = (tagId: string) =>
    setChanges((current) => {
      const next = new Map(current);
      const change = nextChange(coverage(tagId), current.get(tagId));
      if (change) next.set(tagId, change);
      else next.delete(tagId);
      return next;
    });
  const create = () => {
    if (!canCreate) return;
    setNewNames((current) => [...current, trimmed]);
    setQuery("");
  };

  const adds = [...changes.values()].filter((c) => c === "add").length;
  const removes = changes.size - adds;
  const addCount = adds + newNames.length;
  const summary =
    addCount > 0 && removes > 0
      ? `Adds ${plural(addCount, "tag")}, removes ${fmtInt(removes)}`
      : addCount > 0
        ? `Adds ${plural(addCount, "tag")}`
        : removes > 0
          ? `Removes ${plural(removes, "tag")}`
          : "No changes yet";

  const apply = () => {
    const addTags = [
      ...availableTags
        .filter((tag) => changes.get(tag.id) === "add")
        .map((tag) => tag.name),
      ...newNames,
    ];
    const removeTagIds = [...changes]
      .filter(([, change]) => change === "remove")
      .map(([tagId]) => tagId);
    onApply({
      addTags: addTags.length > 0 ? addTags : undefined,
      removeTagIds: removeTagIds.length > 0 ? removeTagIds : undefined,
    });
  };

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
          <DialogTitle className="o-sk-dialog-title">
            Tag {plural(selectedCount, "keyword")}
          </DialogTitle>
        </div>
        <div className="o-sk-dialog-search">
          <span className="o-field">
            <MagnifyingGlassIcon aria-hidden />
            <input
              autoFocus
              value={query}
              placeholder="Find or create a tag"
              aria-label="Find or create a tag"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (canCreate) create();
                else if (visible.length === 1) toggle(visible[0].id);
              }}
            />
          </span>
        </div>
        <ul className="o-sk-list o-sk-pick-list" aria-label="Tags">
          {canCreate ? (
            <li>
              <button
                type="button"
                className="o-sk-list-row o-sk-create"
                onClick={create}
              >
                <PlusIcon aria-hidden />
                <span className="o-sk-list-name">
                  Create <b>“{trimmed}”</b>
                </span>
                <span className="o-kbd">Enter</span>
              </button>
            </li>
          ) : null}
          {newNames.map((name) => (
            <li key={`new:${name}`}>
              <div
                className="o-sk-list-row"
                onClick={() =>
                  setNewNames((current) => current.filter((n) => n !== name))
                }
              >
                <Checkbox
                  label={name}
                  checked
                  onChange={() =>
                    setNewNames((current) => current.filter((n) => n !== name))
                  }
                />
                <i className="o-sk-dot" data-tag="new" aria-hidden />
                <span className="o-sk-list-name">{name}</span>
                <span className="o-sk-list-n o-sk-adds">New</span>
              </div>
            </li>
          ))}
          {visible.map((tag) => {
            const change = changes.get(tag.id);
            const cover = coverage(tag.id);
            const checked =
              change === "add" || (change === undefined && cover === "all");
            const mixed = change === undefined && cover === "some";
            return (
              <li key={tag.id}>
                <div
                  className="o-sk-list-row"
                  title={
                    cover === "some"
                      ? `On some of the selected keywords`
                      : undefined
                  }
                  onClick={() => toggle(tag.id)}
                >
                  <Checkbox
                    label={tag.name}
                    checked={checked}
                    indeterminate={mixed}
                    onChange={() => toggle(tag.id)}
                  />
                  <TagDot tag={tag} />
                  <span className="o-sk-list-name">{tag.name}</span>
                  {change === "add" ? (
                    <span className="o-sk-list-n o-sk-adds">Add</span>
                  ) : change === "remove" ? (
                    <span className="o-sk-list-n o-sk-removes">Remove</span>
                  ) : (
                    <span className="o-sk-list-n">
                      {fmtInt(tag.keywordCount)}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
          {visible.length === 0 && !canCreate && newNames.length === 0 ? (
            <li className="o-sk-list-empty">
              {availableTags.length === 0
                ? "No tags yet. Type a name to create one."
                : "No tags match. Clear the search to see them all."}
            </li>
          ) : null}
        </ul>
        <div className="o-sk-dialog-foot o-sk-foot-split">
          <span className="o-sk-summary" aria-live="polite">
            {summary}
          </span>
          <button type="button" className="o-btn o-btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="o-btn o-btn-primary"
            disabled={isPending || (addCount === 0 && removes === 0)}
            onClick={apply}
          >
            {isPending ? <Spinner size="xs" /> : null}
            Apply
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
