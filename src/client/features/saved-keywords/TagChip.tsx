import { resolveTagColor } from "@/shared/tag-colors";
import type { SavedKeywordTag } from "@/types/keywords";

/** A tag's colour dot. The colour comes from `data-tag` in saved-keywords.css. */
export function TagDot({
  tag,
}: {
  tag: Pick<SavedKeywordTag, "id" | "color">;
}) {
  return <i className="o-sk-dot" data-tag={resolveTagColor(tag)} aria-hidden />;
}

/** A tag on a keyword row; clicking it filters the list by that tag. */
export function TagChip({
  tag,
  pressed,
  onClick,
}: {
  tag: Pick<SavedKeywordTag, "id" | "name" | "color">;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="o-sk-chip"
      data-tag={resolveTagColor(tag)}
      aria-pressed={pressed}
      title={
        pressed
          ? `Stop filtering by “${tag.name}”`
          : `Show keywords tagged “${tag.name}”`
      }
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <TagDot tag={tag} />
      <span className="o-sk-chip-name">{tag.name}</span>
    </button>
  );
}
