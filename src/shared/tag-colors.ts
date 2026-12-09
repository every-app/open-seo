export const TAG_COLOR_KEYS = [
  "slate",
  "rose",
  "amber",
  "lime",
  "emerald",
  "sky",
  "violet",
  "fuchsia",
] as const;

export type TagColorKey = (typeof TAG_COLOR_KEYS)[number];

function isTagColorKey(value: unknown): value is TagColorKey {
  return (
    typeof value === "string" &&
    (TAG_COLOR_KEYS as readonly string[]).includes(value)
  );
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function resolveTagColor(tag: {
  id: string;
  color?: string | null;
}): TagColorKey {
  if (isTagColorKey(tag.color)) return tag.color;
  return TAG_COLOR_KEYS[hashString(tag.id) % TAG_COLOR_KEYS.length];
}
