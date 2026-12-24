import { SlidersHorizontalIcon } from "@phosphor-icons/react";
import { fmtInt } from "@/client/components/optic";
import { resolveTagColor } from "@/shared/tag-colors";
import type { SavedKeywordTagSummary } from "@/types/keywords";
import { TagDot } from "./TagChip";

/**
 * The project's tags as toggles above the table: the lists the user keeps,
 * with their sizes. Choosing tags shows keywords with any of them.
 */
export function SavedKeywordsTagRail({
  tags,
  selectedIds,
  total,
  onChange,
  onManage,
}: {
  tags: SavedKeywordTagSummary[];
  selectedIds: string[];
  /** Every saved keyword in the project. */
  total: number | null;
  onChange: (tagIds: string[]) => void;
  onManage?: () => void;
}) {
  const toggle = (tagId: string) =>
    onChange(
      selectedIds.includes(tagId)
        ? selectedIds.filter((id) => id !== tagId)
        : [...selectedIds, tagId],
    );
  return (
    <div className="o-sk-rail">
      <div className="o-sk-rail-tags" role="group" aria-label="Show tags">
        <button
          type="button"
          className="o-sk-tag"
          aria-pressed={selectedIds.length === 0}
          onClick={() => onChange([])}
        >
          All keywords
          {total != null ? <span className="o-n">{fmtInt(total)}</span> : null}
        </button>
        {tags.map((tag) => (
          <button
            key={tag.id}
            type="button"
            className="o-sk-tag"
            data-tag={resolveTagColor(tag)}
            aria-pressed={selectedIds.includes(tag.id)}
            title={tag.name}
            onClick={() => toggle(tag.id)}
          >
            <TagDot tag={tag} />
            <span className="o-sk-tag-name">{tag.name}</span>
            <span className="o-n">{fmtInt(tag.keywordCount)}</span>
          </button>
        ))}
      </div>
      {onManage && (
        <button
          type="button"
          className="o-btn o-btn-quiet o-sm o-sk-manage"
          onClick={onManage}
        >
          <SlidersHorizontalIcon aria-hidden />
          <span className="o-t">Manage tags</span>
        </button>
      )}
    </div>
  );
}
